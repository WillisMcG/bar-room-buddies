import { db } from '@/lib/db/dexie';
import { createClient } from '@/lib/supabase/client';
import {
  TABLE_MAP,
  applyRemoteDelete,
  saveRemoteRow,
  type DexieTableName,
} from '@/lib/sync/local-store';

const supabase = createClient();

const TABLES = Object.keys(TABLE_MAP) as DexieTableName[];
const LOCAL_NAME = Object.fromEntries(
  Object.entries(TABLE_MAP).map(([local, remote]) => [remote, local]),
) as Record<string, DexieTableName>;

const PULL_PAGE_SIZE = 500;
// Large enough for a whole bracket, whose matches refer to each other
const PUSH_CHUNK_SIZE = 500;
// Re-read a little before the last change seen, in case writes landed out of order
const PULL_OVERLAP_MS = 5 * 60 * 1000;

const FOREIGN_KEY_VIOLATION = '23503';

/** Fired on window when a sync brought in changes from another device. */
export const SYNC_CHANGED_EVENT = 'brb:sync-changed';

export class SyncEngine {
  private userId: string | null = null;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private current: Promise<void> | null = null;
  private paused = false;
  private handleOnline = () => { void this.syncAll(); };

  /** Sync the given account now, then periodically and on reconnect. */
  start(userId: string, intervalMs = 30000) {
    if (this.userId === userId) return;
    this.stop();
    this.userId = userId;
    this.intervalId = setInterval(this.handleOnline, intervalMs);
    window.addEventListener('online', this.handleOnline);
    void this.syncAll();
  }

  stop() {
    this.userId = null;
    if (this.intervalId) clearInterval(this.intervalId);
    this.intervalId = null;
    window.removeEventListener('online', this.handleOnline);
  }

  /** Run one sync, or join the one already running. */
  syncAll(): Promise<void> {
    if (this.paused || !this.userId || !navigator.onLine) return Promise.resolve();
    this.current ??= this.run(this.userId).finally(() => { this.current = null; });
    return this.current;
  }

  /** Wait for any running sync, then hold syncing off while fn runs. */
  async whilePaused<T>(fn: () => Promise<T>): Promise<T> {
    this.paused = true;
    try {
      await this.current;
      return await fn();
    } finally {
      this.paused = false;
    }
  }

  private async run(userId: string) {
    try {
      // Never upload one account's data under another account's login
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user.id !== userId) return;

      // Deletions first: they can free up a game number that a new row reuses
      await this.pushDeletes();
      for (const table of TABLES) await this.pushTable(table);

      let complete = true;
      let changed = false;
      const pulls = [() => this.pullDeletes(), ...TABLES.map((t) => () => this.pullTable(t))];
      for (const pull of pulls) {
        const result = await pull();
        complete = complete && result.ok;
        changed = changed || result.changed;
      }

      if (complete) {
        await db.syncMeta.put({ key: 'lastSynced', value: new Date().toISOString() });
      }
      if (changed) window.dispatchEvent(new Event(SYNC_CHANGED_EVENT));
    } catch (error) {
      console.error('Sync error:', error);
    }
  }

  /** Number of local changes that haven't reached the server yet. */
  async getPendingCount(): Promise<number> {
    const counts = await Promise.all([
      db.pendingDeletes.count(),
      // Booleans are not valid IndexedDB keys, so `synced` can't be queried by index
      ...TABLES.map((t) => (db[t] as any).filter((r: any) => !r.synced).count() as Promise<number>),
    ]);
    return counts.reduce((sum, c) => sum + c, 0);
  }

  // ============================================================
  // PUSH: local → Supabase
  // ============================================================

  private async pushDeletes() {
    for (const { key, table, id } of await db.pendingDeletes.toArray()) {
      const local = table as DexieTableName;
      const { error } = await supabase.from(TABLE_MAP[local]).delete().eq('id', id);

      if (!error) {
        await db.pendingDeletes.delete(key);
      } else if (error.code === FOREIGN_KEY_VIOLATION) {
        // Still in use (e.g. a game type with matches on another device): bring it back
        const { data } = await supabase.from(TABLE_MAP[local]).select('*').eq('id', id);
        await db.pendingDeletes.delete(key);
        if (data?.[0]) await saveRemoteRow(local, data[0]);
      } else {
        console.error(`Delete from ${TABLE_MAP[local]} failed:`, error.message);
      }
    }
  }

  private async pushTable(table: DexieTableName) {
    const unsynced: any[] = await (db[table] as any).filter((r: any) => !r.synced).toArray();

    for (let i = 0; i < unsynced.length; i += PUSH_CHUNK_SIZE) {
      const chunk = unsynced.slice(i, i + PUSH_CHUNK_SIZE);
      if (await this.upsert(table, chunk)) continue;

      // Fall back to one by one so a bad record doesn't block the rest
      if (chunk.length > 1) {
        for (const record of chunk) await this.upsert(table, [record]);
      }
    }
  }

  private async upsert(table: DexieTableName, records: any[]): Promise<boolean> {
    const mapFn = this.mappers[table];
    const { error } = await supabase
      .from(TABLE_MAP[table])
      .upsert(records.map(mapFn), { onConflict: 'id' });

    if (error) {
      console.error(`Push ${TABLE_MAP[table]} error:`, error.message);
      return false;
    }

    // Records edited while the upload was in flight stay unsynced, so the newer
    // version goes up next time
    const sent = new Map(records.map((r) => [r.id, JSON.stringify(mapFn(r))]));
    await (db[table] as any)
      .where('id')
      .anyOf(Array.from(sent.keys()))
      .modify((current: any) => {
        if (JSON.stringify(mapFn(current)) === sent.get(current.id)) current.synced = true;
      });
    return true;
  }

  // ============================================================
  // PULL: Supabase → local
  // ============================================================

  private pullTable(table: DexieTableName) {
    return this.pullChanges(TABLE_MAP[table], (row) => saveRemoteRow(table, row));
  }

  private pullDeletes() {
    return this.pullChanges('deleted_records', async (row) => {
      const table = LOCAL_NAME[row.table_name];
      return table ? applyRemoteDelete(table, row.id) : false;
    });
  }

  /** Fetch every row changed since the last pull and hand it to `apply`. */
  private async pullChanges(remoteTable: string, apply: (row: any) => Promise<boolean>) {
    const metaKey = `cursor_${remoteTable}`;
    const cursor = (await db.syncMeta.get(metaKey))?.value;
    let newest = cursor ? new Date(cursor).getTime() : 0;
    let lastId: string | null = null;
    let changed = false;

    for (;;) {
      let query = supabase.from(remoteTable).select('*');
      if (cursor) {
        const since = new Date(new Date(cursor).getTime() - PULL_OVERLAP_MS).toISOString();
        query = query.gte('server_updated_at', since);
      }
      // Page by id, not offset, so rows changing meanwhile can't shift between pages
      if (lastId) query = query.gt('id', lastId);
      const { data, error } = await query.order('id').limit(PULL_PAGE_SIZE);

      if (error) {
        console.error(`Pull ${remoteTable} error:`, error.message);
        return { ok: false, changed };
      }
      for (const row of data as any[]) {
        if (await apply(row)) changed = true;
        newest = Math.max(newest, new Date(row.server_updated_at).getTime());
        lastId = row.id;
      }
      if (data.length < PULL_PAGE_SIZE) break;
    }

    if (newest) await db.syncMeta.put({ key: metaKey, value: new Date(newest).toISOString() });
    return { ok: true, changed };
  }

  // ============================================================
  // FIELD MAPPERS: Dexie record → Supabase row
  // Strip local-only fields (blobs, etc.) before pushing
  // ============================================================

  private mapProfile = (p: any) => ({
    id: p.id,
    email: p.email,
    display_name: p.display_name,
    avatar_url: p.avatar_url,
    is_local: p.is_local,
    device_id: p.device_id,
    merged_into: p.merged_into,
    venue_id: p.venue_id,
    created_at: p.created_at,
  });

  private mapGameType = (g: any) => ({
    id: g.id,
    name: g.name,
    is_system: g.is_system,
    win_condition_type: g.win_condition_type,
    created_by: g.created_by,
    rules_notes: g.rules_notes,
    default_format: g.default_format,
    default_format_target: g.default_format_target,
  });

  private mapVenue = (v: any) => ({
    id: v.id,
    name: v.name,
    logo_url: v.logo_url,
    accent_color: v.accent_color,
    owner_id: v.owner_id,
    created_at: v.created_at,
  });

  private mapMatch = (m: any) => ({
    id: m.id,
    game_type_id: m.game_type_id,
    match_mode: m.match_mode || 'singles',
    player_1_id: m.player_1_id,
    player_2_id: m.player_2_id,
    player_1_partner_id: m.player_1_partner_id,
    player_2_partner_id: m.player_2_partner_id,
    format: m.format,
    format_target: m.format_target,
    player_1_score: m.player_1_score,
    player_2_score: m.player_2_score,
    winner_id: m.winner_id,
    started_at: m.started_at,
    completed_at: m.completed_at,
    status: m.status,
    venue_id: m.venue_id,
    local_updated_at: m.local_updated_at,
  });

  private mapGame = (g: any) => ({
    id: g.id,
    match_id: g.match_id,
    game_number: g.game_number,
    winner_id: g.winner_id,
    completed_at: g.completed_at,
  });

  private mapSession = (s: any) => ({
    id: s.id,
    game_type_id: s.game_type_id,
    session_mode: s.session_mode || 'singles',
    rotation_mode: s.rotation_mode || 'king_of_table',
    status: s.status,
    started_at: s.started_at,
    completed_at: s.completed_at,
    participant_ids: s.participant_ids,
    table_player_ids: s.table_player_ids,
    waiting_queue: s.waiting_queue,
    teams: s.teams || [],
    table_team_ids: s.table_team_ids || null,
    waiting_team_queue: s.waiting_team_queue || [],
    venue_id: s.venue_id,
    local_updated_at: s.local_updated_at,
  });

  private mapSessionGame = (sg: any) => ({
    id: sg.id,
    session_id: sg.session_id,
    game_number: sg.game_number,
    player_1_id: sg.player_1_id,
    player_2_id: sg.player_2_id,
    player_1_partner_id: sg.player_1_partner_id,
    player_2_partner_id: sg.player_2_partner_id,
    winner_id: sg.winner_id,
    completed_at: sg.completed_at,
    prev_table_players: sg.prev_table_players,
    prev_queue: sg.prev_queue,
    prev_table_teams: sg.prev_table_teams || null,
    prev_team_queue: sg.prev_team_queue || [],
  });

  private mapTournament = (t: any) => ({
    id: t.id,
    name: t.name,
    game_type_id: t.game_type_id,
    format: t.format,
    match_mode: t.match_mode || 'singles',
    match_format: t.match_format,
    match_format_target: t.match_format_target,
    status: t.status,
    seeding_method: t.seeding_method,
    total_participants: t.total_participants,
    started_at: t.started_at,
    completed_at: t.completed_at,
    winner_id: t.winner_id,
    venue_id: t.venue_id,
    local_updated_at: t.local_updated_at,
  });

  private mapTournamentParticipant = (tp: any) => ({
    id: tp.id,
    tournament_id: tp.tournament_id,
    player_id: tp.player_id,
    partner_id: tp.partner_id,
    seed_position: tp.seed_position,
    status: tp.status,
    eliminated_round: tp.eliminated_round,
  });

  private mapTournamentMatch = (tm: any) => ({
    id: tm.id,
    tournament_id: tm.tournament_id,
    match_number: tm.match_number,
    round_number: tm.round_number,
    match_order_in_round: tm.match_order_in_round,
    bracket_type: tm.bracket_type,
    player_1_id: tm.player_1_id,
    player_2_id: tm.player_2_id,
    player_1_partner_id: tm.player_1_partner_id,
    player_2_partner_id: tm.player_2_partner_id,
    player_1_seed: tm.player_1_seed,
    player_2_seed: tm.player_2_seed,
    player_1_score: tm.player_1_score,
    player_2_score: tm.player_2_score,
    winner_id: tm.winner_id,
    is_bye: tm.is_bye,
    status: tm.status,
    completed_at: tm.completed_at,
    next_winner_match_id: tm.next_winner_match_id,
    next_winner_slot: tm.next_winner_slot,
    next_loser_match_id: tm.next_loser_match_id,
    next_loser_slot: tm.next_loser_slot,
    local_updated_at: tm.local_updated_at,
  });

  private mapTournamentGame = (tg: any) => ({
    id: tg.id,
    tournament_match_id: tg.tournament_match_id,
    game_number: tg.game_number,
    winner_id: tg.winner_id,
    completed_at: tg.completed_at,
  });

  private mapTeam = (t: any) => ({
    id: t.id,
    player_1_id: t.player_1_id,
    player_2_id: t.player_2_id,
    team_name: t.team_name,
    created_at: t.created_at,
    venue_id: t.venue_id,
  });

  private mappers: Record<DexieTableName, (record: any) => Record<string, unknown>> = {
    profiles: this.mapProfile,
    gameTypes: this.mapGameType,
    venues: this.mapVenue,
    matches: this.mapMatch,
    games: this.mapGame,
    sessions: this.mapSession,
    sessionGames: this.mapSessionGame,
    tournaments: this.mapTournament,
    tournamentParticipants: this.mapTournamentParticipant,
    tournamentMatches: this.mapTournamentMatch,
    tournamentGames: this.mapTournamentGame,
    teams: this.mapTeam,
  };
}

// Singleton
let syncEngine: SyncEngine | null = null;

export function getSyncEngine(): SyncEngine {
  if (!syncEngine) {
    syncEngine = new SyncEngine();
  }
  return syncEngine;
}
