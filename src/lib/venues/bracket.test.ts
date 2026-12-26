import { describe, expect, it } from 'vitest';
import { bothSides, bracketPages, bracketRounds, standings } from './bracket';
import type { EventGame } from './events';

type Row = [bracket: 'winners' | 'losers' | 'final', round: number, winner: number | null, loser: number | null];
const games = (rows: Row[]) =>
  rows.map(([bracket, round, winner, loser], i) => ({
    id: String(i), position: i + 1, round, bracket, status: loser === null ? (winner ? 'bye' : 'scheduled') : 'completed',
    sides: [{ side: 1, is_empty: false, entry: winner, won: loser ? true : null }, { side: 2, is_empty: winner !== null && loser === null, entry: loser, won: loser ? false : null }],
  })) as unknown as EventGame[];

describe('standings', () => {
  it('ranks single elimination, sharing places within a round', () => {
    const list = games([['winners', 1, 1, null], ['winners', 1, 4, 5], ['winners', 1, 2, 7], ['winners', 1, 3, 6],
      ['winners', 2, 1, 4], ['winners', 2, 2, 3], ['winners', 3, 1, 2]]);
    expect(standings({ games: list, bracket: 'single', winner: 1 })).toEqual([
      { place: 1, entry: 1 }, { place: 2, entry: 2 }, { place: 3, entry: 4 }, { place: 3, entry: 3 },
      { place: 5, entry: 5 }, { place: 5, entry: 7 }, { place: 5, entry: 6 },
    ]);
  });

  it('gives known places while a tournament is still going', () => {
    const list = games([['winners', 1, 1, 4], ['winners', 1, 2, null]]);
    list[1].status = 'scheduled';
    list[1].sides[1].entry = 3;
    list[1].sides[1].is_empty = false;
    expect(standings({ games: list, bracket: 'single', winner: null })).toEqual([{ place: 3, entry: 4 }]);
  });

  it('does not count a first loss in double elimination', () => {
    const list = games([['winners', 1, 1, 4], ['winners', 1, 2, 3], ['winners', 2, 1, 2],
      ['losers', 1, 3, 4], ['losers', 2, 3, 2], ['final', 1, 3, 1]]);
    expect(standings({ games: list, bracket: 'double', winner: 3 }).map((s) => s.entry)).toEqual([3, 1, 2, 4]);
    expect(standings({ games: list, bracket: 'double', winner: 3 }).map((s) => s.place)).toEqual([1, 2, 3, 4]);
    // The first final was not a second loss for 1, who then won the second
    const two = games([['winners', 1, 1, 4], ['winners', 1, 2, 3], ['winners', 2, 1, 2],
      ['losers', 1, 3, 4], ['losers', 2, 3, 2], ['final', 1, 3, 1], ['final', 2, 1, 3]]);
    expect(standings({ games: two, bracket: 'double', winner: 1 }).map((s) => [s.place, s.entry])).toEqual([[1, 1], [2, 3], [3, 2], [4, 4]]);
    expect(standings({ games: two.slice(0, 6).concat({ ...two[6], status: 'scheduled' }), bracket: 'double', winner: null }).map((s) => s.entry)).toEqual([2, 4]);
    expect(bracketRounds(list).losers.map((r) => r.title)).toEqual(['Losers round 1', 'Losers final']);
  });
});

describe('bracketPages', () => {
  const sizes = (...counts: number[]) => counts.map((n, i) => ({
    title: String(i), games: games(Array.from({ length: n }, (): Row => ['winners', i + 1, null, null])),
  }));
  const shape = (rounds: ReturnType<typeof sizes>) => bracketPages(rounds).map((page) => page.map((r) => r.games.length));

  it('keeps a small bracket whole', () => expect(shape(sizes(4, 2, 1))).toEqual([[4, 2, 1]]));
  it('splits a big one, with the late rounds last', () =>
    expect(shape(sizes(16, 8, 4, 2, 1))).toEqual([[4, 2, 1], [4, 2, 1], [4, 2, 1], [4, 2, 1], [2, 1]]));
  it('splits a losers bracket', () => expect(shape(sizes(8, 8, 4, 4, 2, 2, 1, 1))).toEqual([[4, 4, 2, 2, 1, 1], [4, 4, 2, 2, 1, 1], [1, 1]]));
  it('drops rounds that are over', () => {
    const rounds = sizes(8, 4, 2, 1);
    rounds[0].games.forEach((g) => { g.status = 'completed'; });
    expect(shape(rounds)).toEqual([[4, 2, 1]]);
  });
  it('puts both sides on one screen, once they fit', () => {
    const both = (done: number[], w: number[], l: number[]) => {
      const [winners, losers] = [sizes(...w), sizes(...l)];
      [winners, losers].forEach((side, i) => side.slice(0, done[i]).forEach((r) => r.games.forEach((g) => { g.status = 'completed'; })));
      const result = bothSides(winners, losers);
      return result && [result.winners, result.losers].map((side) => side.map((r) => r.games.length));
    };
    expect(both([0, 0], [4, 2, 1], [2, 2, 1, 1])).toEqual([[4, 2, 1], [2, 2, 1, 1]]);
    expect(both([0, 0], [8, 4, 2, 1], [4, 4, 2, 2, 1, 1])).toBeNull();
    expect(both([1, 1], [8, 4, 2, 1], [4, 4, 2, 2, 1, 1])).toEqual([[4, 2, 1], [4, 2, 2, 1, 1]]);
    expect(both([0, 0], [4, 2, 1], [])).toBeNull();
  });
  it('handles no losers bracket', () => expect(bracketPages([])).toEqual([]));
});
