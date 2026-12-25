/** Every order equally likely. */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

/** Splits people into two random teams. With an odd number, one team has an extra player. */
export function shuffleTeams<T>(people: T[], random?: () => number): [T[], T[]] {
  const pool = shuffle(people, random);
  const half = Math.ceil(pool.length / 2);
  return [pool.slice(0, half), pool.slice(half)];
}

/** Splits a list into groups of a size, in order. The last one may be short. */
export function inGroups<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}
