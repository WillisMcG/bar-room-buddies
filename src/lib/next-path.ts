/** Where to go after signing in. Anything that could lead to another site becomes the home page. */
export function safeNext(path: string | null | undefined): string {
  if (!path?.startsWith('/')) return '/';
  try {
    const url = new URL(path, 'http://app.invalid');
    if (url.origin !== 'http://app.invalid' || url.pathname.startsWith('//')) return '/';
    return url.pathname + url.search;
  } catch {
    return '/';
  }
}

/** The join code in a link from a QR code, or null for any other page. */
export const joinCodeIn = (path: string) => path.match(/^\/join\/([a-z0-9]+)$/i)?.[1] ?? null;
