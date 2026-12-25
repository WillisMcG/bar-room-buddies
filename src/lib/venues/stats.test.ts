import { describe, expect, it } from 'vitest';
import { summarize, winRate, type PersonGame } from './stats';

const game = (won: boolean, extra: Partial<PersonGame> = {}): PersonGame => ({
  game_id: 'g', event_id: 'e', kind: 'match', event_name: null, game: '8-Ball', at: '', won, score: 0, other_score: 0,
  partners: [], opponents: [{ person: 'dave', name: 'Dave' }], ...extra,
});

describe('summarize', () => {
  it('counts wins, losses and streaks from newest to oldest', () => {
    const stats = summarize([true, true, false, true, true, true, false].map((won) => game(won)));
    expect(stats).toMatchObject({ wins: 5, losses: 2, streak: { won: true, length: 2 }, bestStreak: 3 });
    expect(winRate(stats)).toBe(71.4);
  });

  it('handles no games, and one long losing run', () => {
    expect(summarize([])).toMatchObject({ wins: 0, losses: 0, streak: null, bestStreak: 0 });
    expect(summarize([game(false), game(false)]).streak).toEqual({ won: false, length: 2 });
  });

  it('keeps games, opponents and partners apart, and skips deleted accounts', () => {
    const stats = summarize([
      game(true, { game: '9-Ball', partners: [{ person: 'pat', name: 'Pat' }], opponents: [{ person: 'dave', name: 'Dave' }, { person: 'gus', name: 'Gus' }] }),
      game(false),
      game(true, { opponents: [{ person: null, name: 'Former player' }] }),
    ]);
    expect(stats.byGame).toEqual([{ name: '8-Ball', wins: 1, losses: 1 }, { name: '9-Ball', wins: 1, losses: 0 }]);
    expect(stats.opponents).toEqual([
      { person: 'dave', name: 'Dave', wins: 1, losses: 1 },
      { person: 'gus', name: 'Gus', wins: 1, losses: 0 },
    ]);
    expect(stats.partners).toEqual([{ person: 'pat', name: 'Pat', wins: 1, losses: 0 }]);
  });
});
