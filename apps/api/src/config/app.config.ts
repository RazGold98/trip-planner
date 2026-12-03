import type { ConfigService } from '@nestjs/config';

/** Login/register attempts per IP per minute (per route), unless AUTH_RATE_LIMIT_PER_MINUTE is set. */
export const DEFAULT_AUTH_RATE_LIMIT_PER_MINUTE = 10;
export const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;

/** Server-wide settings read from env. env.validation.ts has already checked them. */
export type AppConfig = {
  isProduction: boolean;
  /** false: POST /auth/register answers 403. Default true (production must set it explicitly). */
  allowRegistration: boolean;
  /** Browser origins allowed by CORS. Empty = no CORS headers (same origin via the Vite proxy / Vercel rewrite). */
  corsOrigins: string[];
  authRateLimitPerMinute: number;
  /** Proxy hops in front of the API whose X-Forwarded-For entries are trusted (production). */
  trustProxyHops: number;
};

export function isProductionEnv(env: Record<string, unknown> | NodeJS.ProcessEnv): boolean {
  return String(env.NODE_ENV ?? '').trim() === 'production';
}

export function parseCorsOrigins(value: unknown): string[] {
  return String(value ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function readAppConfig(config: ConfigService): AppConfig {
  const limit = Number(config.get('AUTH_RATE_LIMIT_PER_MINUTE'));
  const hops = Number(config.get('TRUST_PROXY_HOPS'));
  return {
    isProduction: String(config.get('NODE_ENV') ?? '').trim() === 'production',
    allowRegistration: String(config.get('ALLOW_REGISTRATION') ?? '').trim() !== 'false',
    corsOrigins: parseCorsOrigins(config.get('CORS_ORIGINS')),
    authRateLimitPerMinute:
      Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_AUTH_RATE_LIMIT_PER_MINUTE,
    trustProxyHops: Number.isInteger(hops) && hops > 0 ? hops : 1,
  };
}
