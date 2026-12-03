import type { NextFunction, Request, Response } from 'express';

/** The one query key removed: a proxy rewrite (e.g. Vercel's /api/:path*) may add it. */
export const STRAY_QUERY_KEY = 'path';

/**
 * The URL without any `path=` query parameter; everything else is kept byte for byte
 * (order, encoding, repeated keys). Only that exact key is removed, so the ValidationPipe
 * still rejects every other unknown query parameter with 400.
 */
export function withoutStrayPathParam(url: string): string {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return url;

  const kept = url
    .slice(queryStart + 1)
    .split('&')
    .filter((pair) => pair !== '' && decodeKey(pair) !== STRAY_QUERY_KEY);
  const base = url.slice(0, queryStart);
  return kept.length > 0 ? `${base}?${kept.join('&')}` : base;
}

function decodeKey(pair: string): string {
  const equals = pair.indexOf('=');
  const rawKey = equals === -1 ? pair : pair.slice(0, equals);
  try {
    return decodeURIComponent(rawKey.replace(/\+/g, ' '));
  } catch {
    return rawKey;
  }
}

/**
 * Express middleware. Express 5 parses req.query from req.url on every access, so the
 * key is removed from the URL itself (deleting it from req.query would not stick).
 */
export function stripStrayPathQuery(req: Request, _res: Response, next: NextFunction): void {
  if (req.url.includes('?')) {
    req.url = withoutStrayPathParam(req.url);
  }
  next();
}
