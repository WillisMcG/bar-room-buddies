import type { EventDetail, EventGame } from './events';

export interface BracketRound {
  title: string;
  games: EventGame[];
}

/** The bracket in columns: one row of rounds for winners, and one for losers in double elimination. */
export function bracketRounds(games: EventGame[]): { winners: BracketRound[]; losers: BracketRound[]; finals: EventGame[] } {
  const rounds = (bracket: 'winners' | 'losers') => {
    const mine = games.filter((g) => g.bracket === bracket);
    const count = Math.max(0, ...mine.map((g) => g.round ?? 0));
    return Array.from({ length: count }, (_, i) => mine.filter((g) => g.round === i + 1));
  };
  const winners = rounds('winners');
  const losers = rounds('losers');
  const isDouble = losers.length > 0;
  const winnersTitle = (left: number, round: number) =>
    isDouble ? (left === 0 ? 'Winners final' : `Winners round ${round}`)
      : left === 0 ? 'Final' : left === 1 ? 'Semi-finals' : left === 2 ? 'Quarter-finals' : `Round ${round}`;

  return {
    winners: winners.map((list, i) => ({ title: winnersTitle(winners.length - 1 - i, i + 1), games: list })),
    losers: losers.map((list, i) => ({ title: i === losers.length - 1 ? 'Losers final' : `Losers round ${i + 1}`, games: list })),
    finals: games.filter((g) => g.bracket === 'final'),
  };
}

/** The final that follows this one, when the player from the winners side lost it. */
export const secondFinal = (games: EventGame[], game: EventGame) =>
  game.bracket === 'final' ? games.find((g) => g.bracket === 'final' && g.round! > game.round!) : undefined;

/** A slot where someone goes through without playing. This is known from the start. */
export const isBye = (game: EventGame) => game.sides.some((s) => s.is_empty);

export const isReady = (game: EventGame) =>
  game.status === 'scheduled' && game.sides.every((s) => s.entry !== null);

/**
 * Finishing places so far, best first. People knocked out in the same round
 * share a place, and anyone still in is left out.
 */
export function standings(event: Pick<EventDetail, 'games' | 'bracket' | 'winner'>): { place: number; entry: number }[] {
  // The game that knocks someone out has nowhere for its loser to go
  const knockouts = event.games
    .filter((g) => g.status === 'completed' && (event.bracket === 'single' || g.bracket !== 'winners') && !secondFinal(event.games, g))
    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
  const result = event.winner ? [{ place: 1, entry: event.winner }] : [];
  const total = new Set(event.games.flatMap((g) => g.sides.map((s) => s.entry)).filter((e) => e !== null)).size;

  // Count up from last place, because later rounds may not be finished
  let out = 0;
  const places: { place: number; entry: number }[] = [];
  const stages = new Map<string, number[]>();
  for (const g of [...knockouts].reverse()) {
    const key = `${g.bracket}-${g.round}`;
    stages.set(key, [...(stages.get(key) ?? []), g.sides.find((s) => !s.won)!.entry!]);
  }
  const sizes = new Map<string, number>();
  for (const g of event.games) {
    if (!isBye(g)) sizes.set(`${g.bracket}-${g.round}`, (sizes.get(`${g.bracket}-${g.round}`) ?? 0) + 1);
  }
  stages.forEach((entries, key) => {
    out += sizes.get(key) ?? entries.length;
    entries.forEach((entry) => places.push({ place: total - out + 1, entry }));
  });
  return [...result, ...places.sort((a, b) => a.place - b.place)];
}

const isOver = (round: BracketRound) => round.games.every((g) => isBye(g) || g.status === 'completed');

export const rowsOf = (rounds: BracketRound[]) => Math.max(0, ...rounds.map((r) => r.games.length));

/**
 * Double elimination on one screen, or null while it is too big for that.
 * Rounds that are over make room for the ones still to come.
 */
export function bothSides(winners: BracketRound[], losers: BracketRound[]): { winners: BracketRound[]; losers: BracketRound[] } | null {
  let w = winners;
  let l = losers;
  if (l.length === 0) return null;
  while (rowsOf(w) + rowsOf(l) > 8 || w.length > 5 || l.length > 5) {
    // The side that takes the most room gives first
    const sides = [{ side: 'w', rounds: w }, { side: 'l', rounds: l }]
      .filter(({ rounds }) => rounds.length > 1 && isOver(rounds[0]))
      .sort((a, b) => Math.max(rowsOf(b.rounds), b.rounds.length) - Math.max(rowsOf(a.rounds), a.rounds.length));
    if (sides.length === 0) return null;
    if (sides[0].side === 'w') w = w.slice(1);
    else l = l.slice(1);
  }
  return { winners: w, losers: l };
}

const MAX_ROWS = 4;

/**
 * A bracket in parts that can be read across a room. A big one drops rounds
 * that are over, then splits from top to bottom, with the late rounds last.
 */
export function bracketPages(rounds: BracketRound[]): BracketRound[][] {
  let left = rounds;
  while (left.length > 1 && left[0].games.length > MAX_ROWS && isOver(left[0])) {
    left = left.slice(1);
  }
  const parts = Math.ceil((left[0]?.games.length ?? 0) / MAX_ROWS);
  if (parts <= 1) return left.length > 0 ? [left] : [];
  const early = left.filter((r) => r.games.length >= parts);
  const late = left.slice(early.length);
  return [
    ...Array.from({ length: parts }, (_, i) => early.map((r) => {
      const size = r.games.length / parts;
      return { ...r, games: r.games.slice(i * size, (i + 1) * size) };
    })),
    ...(late.length > 0 ? [late] : []),
  ];
}
