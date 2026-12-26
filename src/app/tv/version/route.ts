export const dynamic = 'force-static';

/** When this version of the app was built. Made once per build, so it changes when a new one is published. */
export function GET() {
  return new Response(String(Date.now()));
}
