import { describe, expect, it } from 'vitest';
import { socialError } from './social';

describe('socialError', () => {
  it('names who it was', () => {
    expect(socialError('facebook', '1')).toBe('Facebook sign-in did not finish. Try again.');
    expect(socialError('google', 'email')).toContain('Your Google account did not share an email address');
  });
  it('ignores anything it does not know', () => {
    expect(socialError(undefined, '1')).toBe('Sign-in did not finish. Try again.');
    expect(socialError('toString', '1')).toBe('Sign-in did not finish. Try again.');
  });
});
