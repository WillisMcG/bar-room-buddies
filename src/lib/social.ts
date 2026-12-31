/** Other accounts people can sign in with. */
export const SOCIAL_LABELS = { google: 'Google', facebook: 'Facebook' };

export type SocialProvider = keyof typeof SOCIAL_LABELS;

/** What to say when signing in with another account did not finish. */
export function socialError(provider: string | undefined, reason: string | undefined): string {
  const name = provider && Object.hasOwn(SOCIAL_LABELS, provider) ? SOCIAL_LABELS[provider as SocialProvider] : null;
  if (reason === 'email') return `Your ${name ?? 'other'} account did not share an email address. Sign up with your email below instead.`;
  return `${name ? `${name} sign-in` : 'Sign-in'} did not finish. Try again.`;
}
