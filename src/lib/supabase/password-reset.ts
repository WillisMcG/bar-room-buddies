import { createClient as createPlainClient } from '@supabase/supabase-js';
import { createClient } from './client';

/** Emails a link to the reset page. It works in any browser, because mail apps often open links in their own. */
export async function sendResetLink(email: string, next: string): Promise<string | null> {
  const supabase = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'brb-reset' },
  });
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password?next=${encodeURIComponent(next)}`,
  });
  if (!error) return null;
  console.error('Reset email was not sent:', error.message);
  return error.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'The email could not be sent. Try again.';
}

/** Signs in with the link from the email. False when it is used up, too old or missing. */
export async function openResetLink(hash: string): Promise<boolean> {
  const link = new URLSearchParams(hash.replace(/^#/, ''));
  const access_token = link.get('access_token');
  const refresh_token = link.get('refresh_token');
  if (link.get('type') !== 'recovery' || !access_token || !refresh_token) return false;
  const { error } = await createClient().auth.setSession({ access_token, refresh_token });
  return !error;
}

export async function setPassword(password: string): Promise<string | null> {
  const { error } = await createClient().auth.updateUser({ password });
  return error?.message ?? null;
}
