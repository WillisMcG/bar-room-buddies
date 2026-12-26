import { createClient } from '@/lib/supabase/client';
import { unwrap } from './api';

export type EventKind = 'match' | 'open_table' | 'tournament' | 'team_round_robin';
export type Mode = 'singles' | 'doubles' | 'scotch_doubles' | 'triples';
export type Sport = 'pool' | 'cards';
export type Format = 'single' | 'race_to' | 'best_of';
/** two_teams: the same two play all night, with no line. */
export type Rotation = 'two_teams' | 'king_of_table' | 'winners_out' | 'round_robin' | 'straight_rotation';
export type BracketType = 'single' | 'double';
export type SideNumber = 1 | 2;

export const KIND_LABELS: Record<EventKind, string> = {
  match: 'Match',
  open_table: 'Open table',
  tournament: 'Tournament',
  team_round_robin: 'Team round robin',
};

export const MODE_LABELS: Record<Mode, string> = {
  singles: 'Singles',
  doubles: 'Doubles',
  scotch_doubles: 'Scotch doubles',
  triples: 'Teams of three',
};

export const SPORT_LABELS: Record<Sport, string> = { pool: 'Pool', cards: 'Cards' };

/** How many people are on each side. */
export const teamSize = (mode: Mode) => (mode === 'singles' ? 1 : mode === 'triples' ? 3 : 2);

export const ROTATIONS: { value: Rotation; label: string; hint: string }[] = [
  { value: 'king_of_table', label: 'King of the Table', hint: 'Winner stays, next up challenges' },
  { value: 'winners_out', label: 'Winner’s Out', hint: 'Winner leaves, loser stays on' },
  { value: 'round_robin', label: 'Round Robin', hint: 'Whoever has met least plays next' },
  { value: 'straight_rotation', label: 'Straight Rotation', hint: 'Both leave, next two play' },
];

export const rotationLabel = (rotation?: Rotation) =>
  rotation === 'two_teams' ? 'Two Teams' : ROTATIONS.find((r) => r.value === rotation)?.label;

export const EUCHRE = '5f0b7c1e-3a64-4d0b-9c55-7e1f2f6f7a10';
export const PEPPER = 'b3d1c2a8-94e7-4f6d-8a1b-60c9d4be5a22';
export const MOST_CARD_TABLES = 8;

export const EIGHT_BALL = '22acd847-51b5-43f4-98c0-ebff66f23a51';

// Team round robin
export const WINNER_POINTS = 10;
export const LOSER_POINTS = [0, 1, 2, 3, 4, 5, 6, 7, 9.5];

export interface GameType {
  id: string;
  /** Null for the ones every venue has. */
  place_id: string | null;
  sport: Sport;
  name: string;
  format: Format;
  /** For cards played one game at a time, the score a game usually goes to. */
  target: number | null;
  rules: string | null;
}

export interface GameSide {
  side: SideNumber;
  /** Null in a tournament until someone gets that far. */
  entry: number | null;
  /** Tournament: nobody will ever get here, so whoever is on the other side goes through. */
  is_empty: boolean;
  name: string | null;
  score: number;
  points: number | null;
  won: boolean | null;
}

export interface Table {
  id: string;
  name: string;
}

export interface TableStatus extends Table {
  sport: Sport;
  /** By any event. */
  in_use: boolean;
}

export interface EventGame {
  id: string;
  position: number | null;
  round: number | null;
  bracket: 'winners' | 'losers' | 'final' | null;
  is_decider: boolean;
  status: 'scheduled' | 'completed' | 'bye';
  completed_at: string | null;
  winner_game: string | null;
  can_change: boolean;
  /** The table it is on now. */
  table_id: string | null;
  /** Place in the venue's line for a table. Null when it is not waiting for one. */
  turn: number | null;
  /** Which side won each rack, in order. */
  racks: SideNumber[];
  sides: [GameSide, GameSide];
}

export interface Entry {
  entry: number;
  name: string;
  /** person is null once someone deletes their account. */
  players: {
    person: string | null;
    name: string;
    /** Team round robin only. */
    points: number | null;
  }[];
}

export interface EventDetail {
  id: string;
  place_id: string;
  kind: EventKind;
  name: string | null;
  game: string;
  sport: Sport;
  /** The usual winning score, when each game has a final score. */
  play_to: number | null;
  mode: Mode;
  format: Format;
  target: number | null;
  bracket: BracketType | null;
  /** Open table only. */
  state: {
    rotation: Rotation;
    /** The two sides of each table in turn. Use pairsOf. */
    table: number[];
    queue: number[];
    /** Card games: the id of each table, in the same order. */
    places?: string[];
  } | null;
  status: 'active' | 'completed' | 'cancelled';
  ended_early: boolean;
  created_at: string;
  completed_at: string | null;
  can_score: boolean;
  can_manage: boolean;
  can_void: boolean;
  /** Whether the venue has any tables for this sport. */
  has_tables: boolean;
  /** The tables this event uses. */
  tables: Omit<TableStatus, 'sport'>[];
  /** The winning entry. */
  winner: number | null;
  /** Team round robin only. */
  totals: { team: SideNumber; points: number; wins: number }[] | null;
  entries: Entry[];
  games: EventGame[];
}

export interface EventSummary {
  id: string;
  kind: EventKind;
  name: string | null;
  game: string;
  /** Open table only. */
  rotation: Rotation | null;
  status: 'active' | 'completed';
  created_at: string;
  format: Format;
  target: number | null;
  players: number;
  winner: string | null;
  /** Matches, and two teams with what they have scored so far. */
  sides: { name: string; score: number; won: boolean | null }[] | null;
}

export interface PersonRecord {
  person: string;
  name: string;
  wins: number;
  losses: number;
}

export interface Person {
  kind: 'member' | 'guest';
  id: string;
  name: string;
  /** Checked in at the venue now. */
  here?: boolean;
}

export interface NewEvent {
  /** Made by the app, so that sending the same event twice is harmless. */
  id: string;
  placeId: string;
  kind: EventKind;
  gameTypeId: string;
  teams: { players: Person[]; name?: string }[];
  mode?: Mode;
  format?: Format;
  target?: number | null;
  name?: string;
  option?: Rotation | BracketType;
  tableIds?: string[];
}

const playerRow = (person: Person, team: number, teamName?: string) => ({
  [person.kind === 'member' ? 'profile_id' : 'guest_id']: person.id,
  team,
  ...(teamName ? { team_name: teamName } : {}),
});

const rpc = <T>(name: string, args: Record<string, unknown>) => unwrap<T>(createClient().rpc(name, args));

export const formatLabel = (format: Format, target: number | null) =>
  format === 'single' ? 'Single game' : format === 'race_to' ? `Race to ${target}` : `Best of ${target}`;

// ── Reading ──

/** Null when the event does not exist or the person is not a member. */
export const getEvent = (id: string) => rpc<EventDetail | null>('event_detail', { p_event_id: id });

export const listEvents = (placeId: string, options: { limit?: number; before?: string; active?: boolean } = {}) =>
  rpc<EventSummary[]>('place_events', {
    p_place_id: placeId,
    p_limit: options.limit ?? 20,
    p_before: options.before ?? null,
    p_active: options.active ?? false,
  });

export async function countGames(placeId: string): Promise<number> {
  const { count, error } = await createClient()
    .from('games')
    .select('id', { count: 'exact', head: true })
    .eq('place_id', placeId)
    .eq('status', 'completed');
  await unwrap(Promise.resolve({ data: null, error }));
  return count ?? 0;
}

/** Names teams of two or three already have here, by pairKey. */
export async function listPairNames(placeId: string): Promise<Map<string, string>> {
  const pairs = await unwrap<{ person_a: string; person_b: string; person_c: string | null; name: string }[]>(
    createClient().from('place_pairs').select('person_a, person_b, person_c, name').eq('place_id', placeId)
  );
  return new Map(pairs.map((p) => [pairKey([p.person_a, p.person_b, ...(p.person_c ? [p.person_c] : [])]), p.name]));
}

export const pairKey = (ids: string[]) => [...ids].sort().join(' ');

export const listRecords = (placeId: string, gameTypeId: string | null = null, since: string | null = null, sport: Sport | null = null) =>
  rpc<PersonRecord[]>('place_records', { p_place_id: placeId, p_game_type_id: gameTypeId, p_since: since, p_sport: sport });

export const listGameTypes = async (placeId: string) => {
  const types = await unwrap<GameType[]>(
    createClient()
      .from('game_types')
      .select('id, place_id, sport, name, format, target, rules')
      .or(`place_id.is.null,place_id.eq.${placeId}`)
  );
  return types.sort((a, b) => Number(!!a.place_id) - Number(!!b.place_id)
    || (a.place_id ? a.name.localeCompare(b.name) : a.name.localeCompare(b.name, undefined, { numeric: true })));
};

// ── Setting up ──

export const startEvent = (event: NewEvent) =>
  rpc<string>('start_event', {
    p_id: event.id,
    p_place_id: event.placeId,
    p_kind: event.kind,
    p_game_type_id: event.gameTypeId,
    p_players: event.teams.flatMap((team, i) => team.players.map((p) => playerRow(p, i + 1, team.name))),
    p_mode: event.mode ?? 'singles',
    p_format: event.format ?? 'single',
    p_target: event.target ?? null,
    p_name: event.name ?? null,
    p_option: event.option ?? null,
    p_tables: event.tableIds ?? [],
  });

export type CardStyle = 'two_teams' | 'king_of_table' | 'tournament';

/** Starts a card game, on tables that are free or newly added. For two teams every table is an event of its own. */
export const startCards = (event: Pick<NewEvent, 'id' | 'placeId' | 'gameTypeId' | 'teams' | 'mode' | 'name'> & { style: CardStyle; tables: number; bracket: BracketType }) =>
  rpc<string>('start_cards', {
    p_id: event.id,
    p_place_id: event.placeId,
    p_game_type_id: event.gameTypeId,
    p_style: event.style,
    p_players: event.teams.flatMap((team, i) => team.players.map((p) => playerRow(p, i + 1, team.name))),
    p_mode: event.mode,
    p_count: event.tables,
    p_name: event.name ?? null,
    p_bracket: event.bracket,
  });

export const saveGameType = (
  placeId: string,
  id: string | null,
  { sport, ...values }: Pick<GameType, 'sport' | 'name' | 'format' | 'target' | 'rules'>
) => {
  const table = createClient().from('game_types');
  return unwrap(id
    ? table.update(values).eq('id', id).select('id').single()
    : table.insert({ ...values, sport, place_id: placeId }).select('id').single());
};

export const deleteGameType = (id: string) =>
  unwrap(createClient().from('game_types').delete().eq('id', id).select('id').single());

// ── Scoring. Sending the same score twice is harmless, so these can be retried. ──

/** The winner's score, then the loser's. Only for events where hasFinalScore. */
export type FinalScore = [number, number];
const scoreArgs = (score?: FinalScore) => (score ? { p_winner_score: score[0], p_loser_score: score[1] } : {});

/** Whether each game ends with a score for both sides: cards, unless a match is best of several. */
export const hasFinalScore = (event: Pick<EventDetail, 'sport' | 'format'>) => event.sport === 'cards' && event.format === 'single';

export const recordRack = (gameId: string, number: number, side: SideNumber, score?: FinalScore) =>
  rpc<void>('record_rack', { p_game_id: gameId, p_number: number, p_side: side, ...scoreArgs(score) });

export const recordTableGame = (eventId: string, number: number, winner: number, loser: number, score?: FinalScore) =>
  rpc<void>('record_table_game', { p_event_id: eventId, p_number: number, p_winner: winner, p_loser: loser, ...scoreArgs(score) });

export const recordResult = (gameId: string, winner: SideNumber, loserPoints: number) =>
  rpc<void>('record_game_result', { p_game_id: gameId, p_winner: winner, p_loser_points: loserPoints });

// ── Tables ──

export const listTables = (placeId: string) =>
  rpc<TableStatus[]>('place_tables', { p_place_id: placeId });

export const addTable = (placeId: string, name: string, sport: Sport) =>
  unwrap(createClient().from('place_equipment').insert({ place_id: placeId, name, sport }).select('id').single());

export const renameTable = (id: string, name: string) =>
  unwrap(createClient().from('place_equipment').update({ name }).eq('id', id).select('id').single());

export const deleteTable = (id: string) =>
  rpc<void>('delete_table', { p_equipment_id: id });

export const setEventTables = (eventId: string, tableIds: string[]) =>
  rpc<void>('set_event_tables', { p_event_id: eventId, p_tables: tableIds });

export const setCardTables = (eventId: string, count: number) =>
  rpc<void>('set_card_tables', { p_event_id: eventId, p_count: count });

export const setGameTable = (gameId: string, tableId: string) =>
  rpc<void>('set_game_table', { p_game_id: gameId, p_equipment_id: tableId });

/** Games waiting for a table, next one first. */
export const inLine = (games: EventGame[]) =>
  games.filter((g) => g.turn !== null).sort((a, b) => a.turn! - b.turn!);

/** The players on a team with a name of its own. Null when the entry's name already says who they are. */
export function playersOf(event: Pick<EventDetail, 'entries' | 'kind'>, entry: number | null): string | null {
  const found = event.kind === 'team_round_robin' ? undefined : event.entries.find((e) => e.entry === entry);
  const players = found?.players.map((p) => p.name).join(' & ');
  return players && players !== found!.name ? players : null;
}

export const versus = (game: EventGame) => game.sides.map((s) => s.name).join(' vs ');

// ── Changing ──

export const undoRack = (gameId: string, number: number) =>
  rpc<void>('undo_rack', { p_game_id: gameId, p_number: number });

export const undoTableGame = (eventId: string, number: number) =>
  rpc<void>('undo_table_game', { p_event_id: eventId, p_number: number });

export const correctResult = (gameId: string, winner: SideNumber, loserPoints: number) =>
  rpc<void>('correct_game_result', { p_game_id: gameId, p_winner: winner, p_loser_points: loserPoints });

/** Chooses who plays now. table counts from 0. */
export const setTable = (eventId: string, one: number, two: number, table = 0) =>
  rpc<void>('set_table', { p_event_id: eventId, p_one: one, p_two: two, p_table: table + 1 });

export const joinTable = (eventId: string, players: Person[], teamName?: string) =>
  rpc<void>('join_table', { p_event_id: eventId, p_players: players.map((p) => playerRow(p, 0, teamName)) });

/** Puts the person using the app in line, with the rest of their team. */
export const joinLine = (eventId: string, partners: Person[] = [], teamName?: string) =>
  rpc<void>('join_line', { p_event_id: eventId, p_partner: partners.map((p) => playerRow(p, 0, teamName)) });

export const leaveTable = (eventId: string, entry: number) =>
  rpc<void>('leave_table', { p_event_id: eventId, p_entry: entry });

export const namePair = (eventId: string, entry: number, name: string) =>
  rpc<void>('name_pair', { p_event_id: eventId, p_team: entry, p_name: name });

export const resumeEvent = (eventId: string) => rpc<void>('resume_event', { p_event_id: eventId });

export const endEvent = (eventId: string, discard: boolean) =>
  rpc<void>('end_event', { p_event_id: eventId, p_discard: discard });
