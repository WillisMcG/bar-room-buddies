import Dexie, { type EntityTable } from 'dexie';

// ---------- Local Database Types ----------

export interface LocalProfile {
  id: string;
  email: string | null;
  display_name: string;
  avatar_url: string | null;
  avatar_blob: Blob | null;
  is_local: boolean;
  device_id: string | null;
  merged_into: string | null;
  venue_id: string | null;
  created_at: string;
  synced: boolean;
}

export interface LocalGameType {
  id: string;
  name: string;
  is_system: boolean;
  win_condition_type: 'race' | 'points' | 'timed';
  created_by: string | null;
  rules_notes: string | null;
  default_format: 'single' | 'race_to' | 'best_of';
  default_format_target: number | null;
  synced: boolean;
}

export type MatchMode = 'singles' | 'doubles' | 'scotch_doubles';
export type RotationMode = 'king_of_table' | 'round_robin' | 'winners_out' | 'straight_rotation';

export interface LocalMatch {
  id: string;
  game_type_id: string;
  match_mode: MatchMode;
  player_1_id: string;
  player_2_id: string;
  player_1_partner_id: string | null;  // doubles: Team 1 partner
  player_2_partner_id: string | null;  // doubles: Team 2 partner
  format: 'single' | 'race_to' | 'best_of';
  format_target: number | null;
  player_1_score: number;
  player_2_score: number;
  winner_id: string | null;
  started_at: string;
  completed_at: string | null;
  status: 'in_progress' | 'completed' | 'abandoned';
  venue_id: string | null;
  synced: boolean;
  local_updated_at: string;
}

export interface LocalGame {
  id: string;
  match_id: string;
  game_number: number;
  winner_id: string;
  completed_at: string;
  synced: boolean;
}

export interface LocalVenue {
  id: string;
  name: string;
  logo_url: string | null;
  logo_blob: Blob | null;
  accent_color: string;
  owner_id: string;
  created_at: string;
  synced: boolean;
}

export interface LocalSession {
  id: string;
  game_type_id: string;
  session_mode: MatchMode;
  rotation_mode: RotationMode;
  status: 'active' | 'completed';
  started_at: string;
  completed_at: string | null;
  participant_ids: string[];          // All player IDs in this session
  // Singles fields:
  table_player_ids: [string, string]; // The two currently playing (singles)
  waiting_queue: string[];            // Rotation order (singles)
  // Doubles fields:
  teams: Array<[string, string]>;                         // All team pairings
  table_team_ids: [[string, string], [string, string]] | null; // Two teams on table
  waiting_team_queue: Array<[string, string]>;            // Queue of waiting teams
  venue_id: string | null;
  synced: boolean;
  local_updated_at: string;
}

export interface LocalSessionGame {
  id: string;
  session_id: string;
  game_number: number;
  player_1_id: string;
  player_2_id: string;
  player_1_partner_id: string | null;  // doubles partner
  player_2_partner_id: string | null;  // doubles partner
  winner_id: string;
  completed_at: string;
  prev_table_players: [string, string]; // Snapshot for undo (singles)
  prev_queue: string[];                 // Snapshot for undo (singles)
  prev_table_teams: [[string, string], [string, string]] | null; // Snapshot (doubles)
  prev_team_queue: Array<[string, string]>;                      // Snapshot (doubles)
  synced: boolean;
}

export type TournamentFormat = 'single_elimination' | 'double_elimination';
export type TournamentStatus = 'setup' | 'in_progress' | 'completed';
export type BracketType = 'winners' | 'losers' | 'grand_final';
export type TournamentMatchStatus = 'pending' | 'ready' | 'in_progress' | 'completed';

export interface LocalTournament {
  id: string;
  name: string;
  game_type_id: string;
  format: TournamentFormat;
  match_mode: MatchMode;
  match_format: 'single' | 'race_to' | 'best_of';
  match_format_target: number | null;
  status: TournamentStatus;
  seeding_method: 'random' | 'manual';
  total_participants: number;
  started_at: string;
  completed_at: string | null;
  winner_id: string | null;
  venue_id: string | null;
  synced: boolean;
  local_updated_at: string;
}

export interface LocalTournamentParticipant {
  id: string;
  tournament_id: string;
  player_id: string;
  partner_id: string | null;
  seed_position: number;
  status: 'active' | 'eliminated';
  eliminated_round: number | null;
  synced: boolean;
}

export interface LocalTournamentMatch {
  id: string;
  tournament_id: string;
  match_number: number;
  round_number: number;
  match_order_in_round: number;
  bracket_type: BracketType;
  player_1_id: string | null;
  player_2_id: string | null;
  player_1_partner_id: string | null;
  player_2_partner_id: string | null;
  player_1_seed: number | null;
  player_2_seed: number | null;
  player_1_score: number;
  player_2_score: number;
  winner_id: string | null;
  is_bye: boolean;
  status: TournamentMatchStatus;
  completed_at: string | null;
  next_winner_match_id: string | null;
  next_winner_slot: 'player_1' | 'player_2' | null;
  next_loser_match_id: string | null;
  next_loser_slot: 'player_1' | 'player_2' | null;
  synced: boolean;
  local_updated_at: string;
}

export interface LocalTournamentGame {
  id: string;
  tournament_match_id: string;
  game_number: number;
  winner_id: string;
  completed_at: string;
  synced: boolean;
}

export interface LocalTeam {
  id: string;
  player_1_id: string;   // Always the lexicographically smaller ID
  player_2_id: string;   // Always the lexicographically larger ID
  team_name: string;     // Editable display name
  created_at: string;
  venue_id: string | null;
  synced: boolean;
}

export interface SyncMeta {
  key: string;
  value: string;
}

export interface PendingDelete {
  key: string;    // `${table}:${id}`
  table: string;
  id: string;
}

// ---------- System Game Types ----------

// Fixed IDs, matching the rows in Supabase, so every device and the server agree
const SYSTEM_GAME_TYPES: LocalGameType[] = [
  {
    id: '22acd847-51b5-43f4-98c0-ebff66f23a51',
    name: '8-Ball',
    win_condition_type: 'race',
    rules_notes: 'Standard 8-ball rules. Pocket your group (solids or stripes) then the 8-ball.',
    default_format_target: 5,
  },
  {
    id: 'f9b74ca6-316e-4abf-960b-c55c388fb633',
    name: '9-Ball',
    win_condition_type: 'race',
    rules_notes: 'Balls must be pocketed in numerical order (1-9). The player who legally pockets the 9-ball wins.',
    default_format_target: 7,
  },
  {
    id: 'c6a5e65f-35b2-4251-984a-15962157432b',
    name: '10-Ball',
    win_condition_type: 'race',
    rules_notes: 'Call-shot version of 9-ball using balls 1-10. Must call every shot.',
    default_format_target: 7,
  },
  {
    id: '42e63c45-5a73-4bf8-88a7-5a2deec93f29',
    name: 'Straight Pool (14.1)',
    win_condition_type: 'points',
    rules_notes: 'Call-shot game. Each legally pocketed ball is 1 point. Play to an agreed-upon score.',
    default_format_target: 100,
  },
].map((t) => ({
  ...t,
  win_condition_type: t.win_condition_type as LocalGameType['win_condition_type'],
  is_system: true,
  created_by: null,
  default_format: 'race_to' as const,
  synced: true,
}));

// ---------- One database per account ----------

const DB_NAME = 'BarRoomBuddiesDB';
const ACCOUNT_KEY = 'brb_account';
const LEGACY_ACCOUNT_KEY = 'brb_legacy_account';

function currentDbName(): string {
  if (typeof window === 'undefined') return DB_NAME;
  const account = window.localStorage.getItem(ACCOUNT_KEY);
  if (!account || account === window.localStorage.getItem(LEGACY_ACCOUNT_KEY)) return DB_NAME;
  return `${DB_NAME}_${account}`;
}

/**
 * Select the signed-in account's local database. Returns false if the page has
 * to reload because a different one is open. The original, unnamed database
 * goes to the first account that signs in after this was introduced.
 */
export function selectAccountDatabase(userId: string): boolean {
  if (!window.localStorage.getItem(LEGACY_ACCOUNT_KEY)) {
    window.localStorage.setItem(LEGACY_ACCOUNT_KEY, userId);
  }
  window.localStorage.setItem(ACCOUNT_KEY, userId);
  return db.name === currentDbName();
}

// ---------- Database Class ----------

class BarRoomBuddiesDB extends Dexie {
  profiles!: EntityTable<LocalProfile, 'id'>;
  gameTypes!: EntityTable<LocalGameType, 'id'>;
  matches!: EntityTable<LocalMatch, 'id'>;
  games!: EntityTable<LocalGame, 'id'>;
  venues!: EntityTable<LocalVenue, 'id'>;
  syncMeta!: EntityTable<SyncMeta, 'key'>;
  sessions!: EntityTable<LocalSession, 'id'>;
  sessionGames!: EntityTable<LocalSessionGame, 'id'>;
  tournaments!: EntityTable<LocalTournament, 'id'>;
  tournamentParticipants!: EntityTable<LocalTournamentParticipant, 'id'>;
  tournamentMatches!: EntityTable<LocalTournamentMatch, 'id'>;
  tournamentGames!: EntityTable<LocalTournamentGame, 'id'>;
  teams!: EntityTable<LocalTeam, 'id'>;
  pendingDeletes!: EntityTable<PendingDelete, 'key'>;

  constructor() {
    super(currentDbName());

    this.version(1).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
    });

    this.version(2).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
      sessions: 'id, game_type_id, status, started_at, venue_id, synced',
      sessionGames: 'id, session_id, game_number, winner_id, synced',
    });

    // v3: Add doubles support fields (no index changes needed)
    this.version(3).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, match_mode, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
      sessions: 'id, game_type_id, session_mode, status, started_at, venue_id, synced',
      sessionGames: 'id, session_id, game_number, winner_id, synced',
    }).upgrade(tx => {
      // Set defaults for existing records
      tx.table('matches').toCollection().modify(match => {
        if (!match.match_mode) match.match_mode = 'singles';
        if (match.player_1_partner_id === undefined) match.player_1_partner_id = null;
        if (match.player_2_partner_id === undefined) match.player_2_partner_id = null;
      });
      tx.table('sessions').toCollection().modify(session => {
        if (!session.session_mode) session.session_mode = 'singles';
        if (!session.teams) session.teams = [];
        if (!session.table_team_ids) session.table_team_ids = null;
        if (!session.waiting_team_queue) session.waiting_team_queue = [];
      });
      tx.table('sessionGames').toCollection().modify(game => {
        if (game.player_1_partner_id === undefined) game.player_1_partner_id = null;
        if (game.player_2_partner_id === undefined) game.player_2_partner_id = null;
        if (!game.prev_table_teams) game.prev_table_teams = null;
        if (!game.prev_team_queue) game.prev_team_queue = [];
      });
    });

    // v4: Add tournament bracket support
    this.version(4).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, match_mode, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
      sessions: 'id, game_type_id, session_mode, status, started_at, venue_id, synced',
      sessionGames: 'id, session_id, game_number, winner_id, synced',
      tournaments: 'id, game_type_id, format, match_mode, status, started_at, venue_id, synced',
      tournamentParticipants: 'id, tournament_id, player_id, seed_position, status, synced',
      tournamentMatches: 'id, tournament_id, round_number, bracket_type, status, winner_id, synced',
      tournamentGames: 'id, tournament_match_id, game_number, winner_id, synced',
    });

    // v5: Add venue_id to profiles for venue scoping
    this.version(5).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, venue_id, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, match_mode, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
      sessions: 'id, game_type_id, session_mode, status, started_at, venue_id, synced',
      sessionGames: 'id, session_id, game_number, winner_id, synced',
      tournaments: 'id, game_type_id, format, match_mode, status, started_at, venue_id, synced',
      tournamentParticipants: 'id, tournament_id, player_id, seed_position, status, synced',
      tournamentMatches: 'id, tournament_id, round_number, bracket_type, status, winner_id, synced',
      tournamentGames: 'id, tournament_match_id, game_number, winner_id, synced',
    }).upgrade(tx => {
      // Set venue_id to null for existing profiles
      tx.table('profiles').toCollection().modify(profile => {
        if (profile.venue_id === undefined) profile.venue_id = null;
      });
    });

    // v6: Add rotation_mode to sessions
    this.version(6).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, venue_id, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, match_mode, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
      sessions: 'id, game_type_id, session_mode, rotation_mode, status, started_at, venue_id, synced',
      sessionGames: 'id, session_id, game_number, winner_id, synced',
      tournaments: 'id, game_type_id, format, match_mode, status, started_at, venue_id, synced',
      tournamentParticipants: 'id, tournament_id, player_id, seed_position, status, synced',
      tournamentMatches: 'id, tournament_id, round_number, bracket_type, status, winner_id, synced',
      tournamentGames: 'id, tournament_match_id, game_number, winner_id, synced',
    }).upgrade(tx => {
      tx.table('sessions').toCollection().modify(session => {
        if (!session.rotation_mode) session.rotation_mode = 'king_of_table';
      });
    });

    // v7: Add teams table for persistent team names and stats
    this.version(7).stores({
      profiles: 'id, email, display_name, is_local, device_id, merged_into, venue_id, synced',
      gameTypes: 'id, name, is_system, created_by, synced',
      matches: 'id, game_type_id, player_1_id, player_2_id, match_mode, status, winner_id, started_at, completed_at, venue_id, synced, local_updated_at',
      games: 'id, match_id, game_number, winner_id, synced',
      venues: 'id, owner_id, synced',
      syncMeta: 'key',
      sessions: 'id, game_type_id, session_mode, rotation_mode, status, started_at, venue_id, synced',
      sessionGames: 'id, session_id, game_number, winner_id, synced',
      tournaments: 'id, game_type_id, format, match_mode, status, started_at, venue_id, synced',
      tournamentParticipants: 'id, tournament_id, player_id, seed_position, status, synced',
      tournamentMatches: 'id, tournament_id, round_number, bracket_type, status, winner_id, synced',
      tournamentGames: 'id, tournament_match_id, game_number, winner_id, synced',
      teams: 'id, [player_1_id+player_2_id], player_1_id, player_2_id, venue_id, synced',
    });

    // v8: Track deletions for sync; give system game types their fixed IDs
    this.version(8).stores({
      pendingDeletes: 'key',
    }).upgrade(async tx => {
      const fixedIds = new Map(SYSTEM_GAME_TYPES.map(t => [t.name, t.id]));
      const newIds = new Map<string, string>();
      for (const t of await tx.table('gameTypes').toArray()) {
        const fixedId = t.is_system && fixedIds.get(t.name);
        if (fixedId && fixedId !== t.id) newIds.set(t.id, fixedId);
      }
      for (const name of ['matches', 'sessions', 'tournaments']) {
        await tx.table(name).toCollection().modify(row => {
          row.game_type_id = newIds.get(row.game_type_id) ?? row.game_type_id;
        });
      }
      await tx.table('gameTypes').bulkDelete(Array.from(newIds.keys()));
      await tx.table('gameTypes').bulkPut(SYSTEM_GAME_TYPES);
    });

    // Any local edit needs uploading, unless it came from the server or is
    // the sync engine marking a record as uploaded
    for (const table of this.tables) {
      if (!table.schema.idxByName.synced) continue;
      table.hook('updating', (changes, _key, _row, tx) => {
        if ('synced' in changes || (tx as any).fromServer) return undefined;
        return { synced: false };
      });
    }
  }
}

// Singleton instance
export const db = new BarRoomBuddiesDB();

// ---------- Helper Functions ----------

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  let deviceId = window.localStorage.getItem('brb_device_id');
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    window.localStorage.setItem('brb_device_id', deviceId);
  }
  return deviceId;
}

// Singleton promise to prevent race conditions when multiple components
// call seedSystemGameTypes() simultaneously
let _seedPromise: Promise<void> | null = null;

export function seedSystemGameTypes(): Promise<void> {
  if (!_seedPromise) {
    _seedPromise = _doSeedSystemGameTypes();
  }
  return _seedPromise;
}

async function _doSeedSystemGameTypes() {
  const existing = new Set(await db.gameTypes.toCollection().primaryKeys());
  const missing = SYSTEM_GAME_TYPES.filter(t => !existing.has(t.id));
  if (missing.length > 0) {
    await db.gameTypes.bulkPut(missing);
  }
}
