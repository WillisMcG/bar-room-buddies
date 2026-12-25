import { describe, expect, it } from 'vitest';
import type { EventDetail, Rotation } from './events';
import { kingOf, longestRun, tableRecords } from './open-table';

/** Games as [winner, loser], in order. */
const night = (results: [number, number][], table: [number, number], rotation: Rotation = 'king_of_table') => ({
  state: { rotation, table, queue: [] },
  entries: [1, 2, 3].map((entry) => ({ entry, name: `P${entry}`, players: [] })),
  games: results.map(([winner, loser], i) => ({
    position: i + 1, sides: [{ entry: winner, won: true }, { entry: loser, won: false }],
  })),
}) as unknown as EventDetail;

describe('open table', () => {
  it('has no king before the first game', () => {
    expect(kingOf(night([], [1, 2]))).toBeNull();
    expect(longestRun(night([], [1, 2]))).toBeNull();
  });

  it('counts wins in a row for the king', () => {
    expect(kingOf(night([[1, 2], [3, 1], [3, 2]], [3, 1]))).toEqual({ entry: 3, streak: 2 });
    expect(kingOf(night([[1, 2], [1, 3]], [1, 2]))).toEqual({ entry: 1, streak: 2 });
  });

  it('has no king when the winner is off the table, or in other rotations', () => {
    expect(kingOf(night([[1, 2]], [2, 3]))).toBeNull();
    expect(kingOf(night([[1, 2]], [1, 3], 'round_robin'))).toBeNull();
  });

  it('reads games in the order they were played', () => {
    const event = night([[1, 2], [3, 1]], [3, 2]);
    event.games.reverse();
    expect(kingOf(event)).toEqual({ entry: 3, streak: 1 });
  });

  it('finds the longest run and the records', () => {
    const event = night([[1, 2], [1, 3], [2, 1], [2, 3]], [2, 1]);
    expect(longestRun(event)).toEqual({ entry: 1, streak: 2 });
    expect(tableRecords(event).map((r) => [r.entry, r.wins, r.losses])).toEqual([[1, 2, 1], [2, 2, 1], [3, 0, 2]]);
  });
});
