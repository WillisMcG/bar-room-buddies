import { createClient } from '@/lib/supabase/client';
import { unwrap } from './api';

export type Team = 1 | 2;

export const TEAM_NAMES: Record<Team, string> = { 1: 'Team 1', 2: 'Team 2' };
export const WINNER_POINTS = 10;
export const LOSER_POINTS = [0, 1, 2, 3, 4, 5, 6, 7, 9.5];

export interface Person {
  kind: 'member' | 'guest';
  id: string;
  name: string;
}

export interface GameSide {
  side: Team;
  name: string;
  points: number | null;
  won: boolean | null;
}

export interface EventGame {
  id: string;
  round: number | null;
  is_decider: boolean;
  status: 'scheduled' | 'completed' | 'voided';
  can_correct: boolean;
  sides: [GameSide, GameSide];
}

export interface EventDetail {
  id: string;
  place_id: string;
  place_name: string;
  status: 'active' | 'completed' | 'cancelled';
  ended_early: boolean;
  created_at: string;
  can_score: boolean;
  can_manage: boolean;
  /** Null while playing, and when it ended level. */
  winner: Team | null;
  totals: { team: Team; points: number; wins: number }[];
  players: { id: string; team: Team; name: string }[];
  games: EventGame[];
}

export interface EventSummary {
  id: string;
  status: EventDetail['status'];
  created_at: string;
}

export interface GameResult {
  winner: Team;
  loserPoints: number;
}

/** Splits people into two random teams. With an odd number, one team has an extra player. */
export function shuffleTeams<T>(people: T[], random: () => number = Math.random): [T[], T[]] {
  const pool = [...people];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const half = Math.ceil(pool.length / 2);
  return [pool.slice(0, half), pool.slice(half)];
}

export const listEvents = (placeId: string) =>
  unwrap<EventSummary[]>(
    createClient()
      .from('events')
      .select('id, status, created_at')
      .eq('place_id', placeId)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(5)
  );

/** Null when the event does not exist or the person is not a member. */
export const getEvent = (id: string) =>
  unwrap<EventDetail | null>(createClient().rpc('event_detail', { p_event_id: id }));

export const startRoundRobin = (placeId: string, teams: [Person[], Person[]]) =>
  unwrap<string>(
    createClient().rpc('start_team_round_robin', {
      p_place_id: placeId,
      p_players: teams.flatMap((team, i) =>
        team.map((person) => ({
          [person.kind === 'member' ? 'profile_id' : 'guest_id']: person.id,
          team: i + 1,
        }))
      ),
    })
  );

/** Safe to repeat: the database ignores an identical result it already has. */
export const recordResult = (gameId: string, { winner, loserPoints }: GameResult) =>
  unwrap<void>(
    createClient().rpc('record_game_result', { p_game_id: gameId, p_winner: winner, p_loser_points: loserPoints })
  );

export const correctResult = (gameId: string, { winner, loserPoints }: GameResult) =>
  unwrap<void>(
    createClient().rpc('correct_game_result', { p_game_id: gameId, p_winner: winner, p_loser_points: loserPoints })
  );

export const addDecidingGame = (eventId: string, playerOne: string, playerTwo: string) =>
  unwrap<string>(
    createClient().rpc('add_deciding_game', { p_event_id: eventId, p_player_one: playerOne, p_player_two: playerTwo })
  );

export const endEvent = (eventId: string, discard: boolean) =>
  unwrap<void>(createClient().rpc('end_event', { p_event_id: eventId, p_discard: discard }));
