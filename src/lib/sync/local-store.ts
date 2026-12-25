import { db } from '@/lib/db/dexie';

/** Local tables that sync, mapped to their Supabase tables. Parents come before children. */
export const TABLE_MAP = {
  profiles: 'profiles',
  gameTypes: 'game_types',
  venues: 'venues',
  matches: 'matches',
  games: 'games',
  sessions: 'sessions',
  sessionGames: 'session_games',
  tournaments: 'tournaments',
  tournamentParticipants: 'tournament_participants',
  tournamentMatches: 'tournament_matches',
  tournamentGames: 'tournament_games',
  teams: 'teams',
} as const;

export type DexieTableName = keyof typeof TABLE_MAP;

const CHILDREN: Partial<Record<DexieTableName, [DexieTableName, string][]>> = {
  matches: [['games', 'match_id']],
  sessions: [['sessionGames', 'session_id']],
  tournaments: [
    ['tournamentParticipants', 'tournament_id'],
    ['tournamentMatches', 'tournament_id'],
  ],
  tournamentMatches: [['tournamentGames', 'tournament_match_id']],
};

// Columns the server requires to be unique together. Two devices can each create
// such a row while offline; the one that reached the server first wins.
const NATURAL_KEYS: Partial<Record<DexieTableName, [string, string]>> = {
  games: ['match_id', 'game_number'],
  tournamentParticipants: ['tournament_id', 'player_id'],
  tournamentGames: ['tournament_match_id', 'game_number'],
  teams: ['player_1_id', 'player_2_id'],
};

const pendingKey = (table: DexieTableName, id: string) => `${table}:${id}`;

async function removeWithChildren(table: DexieTableName, id: string) {
  for (const [child, foreignKey] of CHILDREN[table] ?? []) {
    const ids = await (db[child] as any).where(foreignKey).equals(id).primaryKeys();
    for (const childId of ids) await removeWithChildren(child, childId);
  }
  await (db[table] as any).delete(id);
}

/** Delete a record (and its children) here, and on the server at the next sync. */
export async function deleteRecord(table: DexieTableName, id: string) {
  await db.transaction('rw', db.tables, async () => {
    await removeWithChildren(table, id);
    await db.pendingDeletes.put({ key: pendingKey(table, id), table, id });
  });
}

/** Apply a deletion made on another device. Returns whether anything changed here. */
export async function applyRemoteDelete(table: DexieTableName, id: string): Promise<boolean> {
  return db.transaction('rw', db.tables, async () => {
    const existed = !!(await (db[table] as any).get(id));
    if (existed) await removeWithChildren(table, id);
    return existed;
  });
}

/**
 * Store a server row locally. Local changes that haven't been uploaded yet,
 * including deletions, are left alone. Returns whether anything changed here.
 */
export async function saveRemoteRow(table: DexieTableName, remote: any): Promise<boolean> {
  const store = db[table] as any;

  return db.transaction('rw', store, db.pendingDeletes, async (tx) => {
    (tx as any).fromServer = true;

    if (await db.pendingDeletes.get(pendingKey(table, remote.id))) return false;

    const existing = await store.get(remote.id);
    if (existing && !existing.synced) return false;
    if (existing && existing.server_updated_at === remote.server_updated_at) return false;

    const naturalKey = NATURAL_KEYS[table];
    if (naturalKey) {
      const [a, b] = naturalKey;
      await store
        .where(a).equals(remote[a])
        .filter((r: any) => r[b] === remote[b] && r.id !== remote.id)
        .delete();
    }

    const row = { ...remote, synced: true };
    // Match the timestamp format the app writes, since some lists sort on the text
    for (const key of Object.keys(row)) {
      if (key.endsWith('_at') && key !== 'server_updated_at' && row[key]) {
        row[key] = new Date(row[key]).toISOString();
      }
    }
    // Local-only fields
    if (table === 'profiles') row.avatar_blob = existing?.avatar_blob ?? null;
    if (table === 'venues') row.logo_blob = existing?.logo_blob ?? null;

    await store.put(row);
    return true;
  });
}
