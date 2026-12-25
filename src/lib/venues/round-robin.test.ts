import { describe, expect, it } from 'vitest';
import { shuffleTeams } from './round-robin';

describe('shuffleTeams', () => {
  it('puts everyone on one team, with teams at most one apart', () => {
    for (let size = 2; size <= 13; size++) {
      const people = Array.from({ length: size }, (_, i) => i);
      const [one, two] = shuffleTeams(people);
      expect([...one, ...two].sort((a, b) => a - b)).toEqual(people);
      expect(one.length - two.length).toBe(size % 2);
    }
  });

  it('makes every split about equally likely', () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 12000; i++) {
      const key = shuffleTeams(['a', 'b', 'c', 'd'])[0].sort().join('');
      counts[key] = (counts[key] ?? 0) + 1;
    }
    expect(Object.keys(counts)).toHaveLength(6);
    for (const count of Object.values(counts)) {
      expect(count).toBeGreaterThan(1700);
      expect(count).toBeLessThan(2300);
    }
  });
});
