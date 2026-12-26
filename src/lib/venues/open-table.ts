import type { EventDetail } from './events';

export interface TableRecord {
  entry: number;
  name: string;
  wins: number;
  losses: number;
  /** Of every game added up. */
  points: number;
}

const winners = (event: Pick<EventDetail, 'games'>) =>
  [...event.games].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).flatMap((g) => g.sides.find((s) => s.won)?.entry ?? []);

/** Everyone's wins and losses at an open table, best first. */
export function tableRecords(event: Pick<EventDetail, 'games' | 'entries'>): TableRecord[] {
  return event.entries
    .map(({ entry, name }) => {
      const sides = event.games.flatMap((g) => g.sides).filter((s) => s.entry === entry);
      const wins = sides.filter((s) => s.won).length;
      return { entry, name, wins, losses: sides.length - wins, points: sides.reduce((sum, s) => sum + s.score, 0) };
    })
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses);
}

/** King of the Table: who won last and is still on, and how many in a row. Null before the first game. */
export function kingOf(event: Pick<EventDetail, 'games' | 'state'>): { entry: number; streak: number } | null {
  const won = winners(event).reverse();
  if (event.state?.rotation !== 'king_of_table' || won.length === 0 || !event.state.table.includes(won[0])) return null;
  const end = won.findIndex((entry) => entry !== won[0]);
  return { entry: won[0], streak: end === -1 ? won.length : end };
}

/** The most wins in a row. The first to get there keeps it. */
export function longestRun(event: Pick<EventDetail, 'games'>): { entry: number; streak: number } | null {
  let best: { entry: number; streak: number } | null = null;
  let run = { entry: 0, streak: 0 };
  for (const entry of winners(event)) {
    run = { entry, streak: entry === run.entry ? run.streak + 1 : 1 };
    if (!best || run.streak > best.streak) best = run;
  }
  return best;
}
