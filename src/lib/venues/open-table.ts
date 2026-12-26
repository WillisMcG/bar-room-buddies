import type { EventDetail } from './events';

export interface TableRecord {
  entry: number;
  name: string;
  wins: number;
  losses: number;
  /** Of every game added up. */
  points: number;
}

/** An open table's tables: who is on each, and its name when it has one. */
export function pairsOf(event: Pick<EventDetail, 'state' | 'tables'>): { sides: [number, number]; name: string | null; id: string | null }[] {
  const { table, places } = event.state!;
  return Array.from({ length: table.length / 2 }, (_, i) => {
    const found = places ? event.tables.find((t) => t.id === places[i]) : i === 0 ? event.tables[0] : undefined;
    return { sides: [table[2 * i], table[2 * i + 1]], name: found?.name ?? (table.length > 2 ? `Table ${i + 1}` : null), id: found?.id ?? null };
  });
}

/** Each entry's wins in a row since it last lost, and when it last won. */
function runs(event: Pick<EventDetail, 'games'>, onWin?: (entry: number, streak: number) => void) {
  const found = new Map<number, { streak: number; at: number }>();
  [...event.games].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).forEach((game, at) => {
    for (const { entry, won } of game.sides) {
      if (entry === null) continue;
      const streak = won ? (found.get(entry)?.streak ?? 0) + 1 : 0;
      found.set(entry, { streak, at });
      if (won) onWin?.(entry, streak);
    }
  });
  return found;
}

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

/** King of the Table: who won last at a table and is still on, and how many in a row. Null before its first game. */
export function kingOf(event: Pick<EventDetail, 'games' | 'state'>, table = 0): { entry: number; streak: number } | null {
  if (event.state?.rotation !== 'king_of_table') return null;
  const all = runs(event);
  const [king] = event.state.table.slice(2 * table, 2 * table + 2)
    .flatMap((entry) => { const run = all.get(entry); return run?.streak ? [{ entry, ...run }] : []; })
    .sort((a, b) => b.at - a.at);
  return king ? { entry: king.entry, streak: king.streak } : null;
}

/** The most wins in a row. The first to get there keeps it. */
export function longestRun(event: Pick<EventDetail, 'games'>): { entry: number; streak: number } | null {
  let best: { entry: number; streak: number } | null = null;
  runs(event, (entry, streak) => {
    if (!best || streak > best.streak) best = { entry, streak };
  });
  return best;
}
