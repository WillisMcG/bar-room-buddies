import { describe, expect, it } from 'vitest';
import { joinCodeIn, safeNext } from './next-path';

describe('safeNext', () => {
  it('keeps pages in this app', () => {
    for (const path of ['/', '/join/ABCDE23456', '/venues/1/play?kind=match']) expect(safeNext(path)).toBe(path);
  });

  it('never leads to another site', () => {
    for (const path of [null, undefined, '', 'join', 'https://evil.test', '//evil.test', '/\\evil.test', '/\t/evil.test', '/.//evil.test', '/x/..//evil.test', 'javascript:alert(1)']) {
      expect(safeNext(path)).toBe('/');
    }
  });
});

describe('joinCodeIn', () => {
  it('finds the code only in a join link', () => {
    expect(joinCodeIn('/join/ABCDE23456')).toBe('ABCDE23456');
    for (const path of ['/', '/join/', '/join/a/b', '/venues/join/abc']) expect(joinCodeIn(path)).toBeNull();
  });
});
