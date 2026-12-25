import { createClient } from '@/lib/supabase/client';
import { unwrap } from './api';
import type { EventKind } from './events';

interface Other {
  person: string | null;
  name: string;
}

export interface PersonGame {
  game_id: string;
  event_id: string;
  kind: EventKind;
  event_name: string | null;
  game: string;
  at: string;
  won: boolean;
  score: number;
  other_score: number;
  partners: Other[];
  opponents: Other[];
}

export interface WinLoss {
  wins: number;
  losses: number;
}

export interface PersonStats extends WinLoss {
  streak: { won: boolean; length: number } | null;
  bestStreak: number;
  byGame: ({ name: string } & WinLoss)[];
  opponents: ({ person: string; name: string } & WinLoss)[];
  partners: ({ person: string; name: string } & WinLoss)[];
}

/** One person's games at a venue, newest first. */
export const listPersonGames = (placeId: string, person: string) =>
  unwrap<PersonGame[]>(createClient().rpc('person_games', { p_place_id: placeId, p_person: person }));

export const winRate = ({ wins, losses }: WinLoss) =>
  wins + losses === 0 ? 0 : Math.round((wins / (wins + losses)) * 1000) / 10;

const played = (r: WinLoss) => r.wins + r.losses;

function add<K, V extends WinLoss>(map: Map<K, V>, key: K, won: boolean, create: () => V) {
  const record = map.get(key) ?? create();
  if (won) record.wins++;
  else record.losses++;
  map.set(key, record);
}

/** games must be newest first. */
export function summarize(games: PersonGame[]): PersonStats {
  const byGame = new Map<string, { name: string } & WinLoss>();
  const opponents = new Map<string, { person: string; name: string } & WinLoss>();
  const partners = new Map<string, { person: string; name: string } & WinLoss>();
  let wins = 0;
  let run = 0;
  let bestStreak = 0;

  for (const g of games) {
    if (g.won) wins++;
    run = g.won ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
    add(byGame, g.game, g.won, () => ({ name: g.game, wins: 0, losses: 0 }));
    for (const [people, map] of [[g.opponents, opponents], [g.partners, partners]] as const) {
      for (const { person, name } of people) {
        if (person) add(map, person, g.won, () => ({ person, name, wins: 0, losses: 0 }));
      }
    }
  }

  const change = games.findIndex((g) => g.won !== games[0].won);
  const most = <T extends WinLoss>(map: Map<unknown, T>) => Array.from(map.values()).sort((a, b) => played(b) - played(a));
  return {
    wins,
    losses: games.length - wins,
    streak: games.length ? { won: games[0].won, length: change < 0 ? games.length : change } : null,
    bestStreak,
    byGame: most(byGame),
    opponents: most(opponents),
    partners: most(partners),
  };
}
