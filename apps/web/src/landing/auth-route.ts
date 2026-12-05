/** Which login/register window the landing page opens with, and where to go after it (pure). */

export type AuthMode = 'login' | 'register';

/** The protected page the user was sent here from (ProtectedRoute puts it in the state). */
function fromPath(state: unknown): string | undefined {
  if (!state || typeof state !== 'object' || !('from' in state)) return undefined;
  const from = (state as { from: unknown }).from;
  // Only a path inside this site ("/x", never "//host" or a full address).
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')
    ? from
    : undefined;
}

/**
 * /register opens the register tab; a redirect from a protected page opens login;
 * otherwise the window starts closed.
 */
export function initialAuthModal(pathname: string, state: unknown): AuthMode | null {
  if (pathname.replace(/\/+$/, '') === '/register') return 'register';
  if (fromPath(state) && fromPath(state) !== '/') return 'login';
  return null;
}

/** Where to go after logging in: back to the protected page, else home. */
export function redirectTarget(state: unknown): string {
  const from = fromPath(state);
  return from && !from.startsWith('/login') && !from.startsWith('/register') ? from : '/';
}
