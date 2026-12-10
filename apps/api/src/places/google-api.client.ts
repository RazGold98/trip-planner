import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleQuotaService } from './google-quota.service';
import { OncePerDayWarning } from '../common/daily-warning';
import { readPlacesConfig } from './places.config';

export const GOOGLE_UPSTREAM_ERROR_MESSAGE = 'Places provider request failed';
export const GOOGLE_NOT_CONFIGURED_MESSAGE = 'Google Maps is not configured';

const TIMEOUT_MS = 10_000;

/** Google answered with a non-2xx status: the same 502 for the client, with that status kept. */
export class GoogleUpstreamError extends BadGatewayException {
  constructor(readonly upstreamStatus: number) {
    super(GOOGLE_UPSTREAM_ERROR_MESSAGE);
  }
}

export type GoogleRequest = {
  /** Short label for logs, e.g. 'places:searchNearby'. Never the URL (it may hold the key). */
  label: string;
  url: string;
  method: 'GET' | 'POST';
  /** Where the API expects the key. Places (New) uses the header; Geocoding uses ?key=. */
  keyIn: 'header' | 'query';
  query?: Record<string, string>;
  body?: unknown;
  fieldMask?: string;
};

/**
 * The only place that talks to Google over HTTP. It:
 *  - counts every request against the shared daily cap (GoogleQuotaService),
 *  - adds the key, and never logs the key, the URL or the request headers,
 *  - turns any upstream failure into a 502 without the raw upstream body.
 */
@Injectable()
export class GoogleApiClient {
  private readonly logger = new Logger(GoogleApiClient.name);
  /** The name of the setting only, never a value. */
  private readonly missingKey = new OncePerDayWarning(
    'GOOGLE_MAPS_SERVER_KEY is not set: Google requests answer 503',
  );
  private readonly key: string | undefined;

  constructor(
    config: ConfigService,
    private readonly quota: GoogleQuotaService,
  ) {
    this.key = readPlacesConfig(config).googleKey;
  }

  async request<T>(req: GoogleRequest): Promise<T> {
    if (!this.key) {
      this.missingKey.warn();
      throw new ServiceUnavailableException(GOOGLE_NOT_CONFIGURED_MESSAGE);
    }
    this.quota.consume();

    const url = new URL(req.url);
    for (const [name, value] of Object.entries(req.query ?? {})) {
      url.searchParams.set(name, value);
    }

    const headers: Record<string, string> = {};
    if (req.keyIn === 'header') headers['X-Goog-Api-Key'] = this.key;
    else url.searchParams.set('key', this.key);
    if (req.fieldMask) headers['X-Goog-FieldMask'] = req.fieldMask;
    if (req.body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await fetch(url, {
        method: req.method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      // Only the error name: messages/causes from fetch can include the URL.
      this.logger.warn(`${req.label}: request failed (${(err as Error)?.name ?? 'Error'})`);
      throw new BadGatewayException(GOOGLE_UPSTREAM_ERROR_MESSAGE);
    }

    if (!res.ok) {
      // Status only. The upstream body is not logged or returned to the client.
      this.logger.warn(`${req.label}: upstream responded ${res.status}`);
      throw new GoogleUpstreamError(res.status);
    }

    try {
      return (await res.json()) as T;
    } catch {
      this.logger.warn(`${req.label}: upstream sent invalid JSON`);
      throw new BadGatewayException(GOOGLE_UPSTREAM_ERROR_MESSAGE);
    }
  }

  /** For callers that need to fail with the same 502 after a 200 with an error status inside. */
  upstreamError(label: string, detail: string): HttpException {
    this.logger.warn(`${label}: ${detail}`);
    return new BadGatewayException(GOOGLE_UPSTREAM_ERROR_MESSAGE);
  }
}
