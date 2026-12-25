import { type NextRequest } from 'next/server';
import { safeNext } from '@/lib/next-path';
import { createServerSupabaseClient } from '@/lib/supabase/server';

// Relative, so people stay on the address they came in on, whatever the server calls itself
const goTo = (path: string) => new Response(null, { status: 303, headers: { Location: path } });

/** Google sends people back here. Finishes signing in, then opens the page they came for. */
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get('next'));
  const code = request.nextUrl.searchParams.get('code');
  if (code) {
    const { error } = await createServerSupabaseClient().auth.exchangeCodeForSession(code);
    if (!error) return goTo(next);
    console.error('Sign-in could not be finished:', error.message);
  }
  return goTo(`/login?failed=1&next=${encodeURIComponent(next)}`);
}
