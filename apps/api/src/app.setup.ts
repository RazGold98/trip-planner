import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { stripStrayPathQuery } from './common/middleware/strip-path-query';
import { readAppConfig } from './config/app.config';

/**
 * HTTP-level settings shared by main.ts and the e2e test app:
 *  - helmet security headers (no CSP: this is a JSON API, the web app is served by Vercel),
 *  - CORS only for the origins in CORS_ORIGINS (none by default: same origin via the proxy),
 *  - trust proxy in production, so req.ip is the client's IP for rate limiting and logs.
 *    TRUST_PROXY_HOPS (default 1 = Render's proxy). With the Vercel /api rewrite in front,
 *    use 2, or every user shares Vercel's IP (and one rate limit).
 *  - drops a stray `path` query parameter that a proxy rewrite may add, before the
 *    ValidationPipe (forbidNonWhitelisted) sees it.
 */
export function configureApp(app: NestExpressApplication): void {
  const settings = readAppConfig(app.get(ConfigService));

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(stripStrayPathQuery);

  if (settings.corsOrigins.length > 0) {
    app.enableCors({
      origin: settings.corsOrigins,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    });
  }

  if (settings.isProduction) {
    app.set('trust proxy', settings.trustProxyHops);
  }
}
