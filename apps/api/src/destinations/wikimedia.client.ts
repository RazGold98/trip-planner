import { BadGatewayException, GatewayTimeoutException, Logger } from '@nestjs/common';

/** The only hosts the server ever calls. Never a host taken from a response or the user. */
export const WIKIMEDIA_API_HOSTS = [
  'he.wikipedia.org',
  'en.wikipedia.org',
  'commons.wikimedia.org',
  // Wikidata: places near a point, their names and images, for timeline photos (place-photos/).
  'www.wikidata.org',
] as const;
export type WikimediaApiHost = (typeof WIKIMEDIA_API_HOSTS)[number];

/** Hosts allowed in the image URLs we hand to the browser (they are not fetched by the server). */
export const WIKIMEDIA_IMAGE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];

export const WIKIMEDIA_TIMEOUT_MS = 8_000;
export const WIKIMEDIA_UPSTREAM_ERROR = 'Destination image provider request failed';
const MAX_REDIRECTS = 2;
const RETRY_DELAY_MS = 300;

export class WikimediaNotFoundError extends Error {}

/**
 * Small JSON client for Wikipedia / Commons. It:
 *  - only calls WIKIMEDIA_API_HOSTS over https, and follows a redirect only on the same host,
 *  - sends a descriptive User-Agent with contact details (Wikimedia User-Agent policy),
 *  - times out after 8 s (504) and retries once on a network error only,
 *  - throws WikimediaNotFoundError on 404, and a 502 without the upstream body otherwise.
 */
export class WikimediaClient {
  private readonly logger = new Logger(WikimediaClient.name);
  private readonly userAgent: string;
  /** Public so tests can set 0. */
  retryDelayMs = RETRY_DELAY_MS;
  timeoutMs = WIKIMEDIA_TIMEOUT_MS;

  constructor(contact: string | undefined) {
    const who = contact ? ` (${contact})` : '';
    this.userAgent = `TripPlanner/1.0${who} Node.js/${process.versions.node}`;
  }

  async getJson<T>(
    host: WikimediaApiHost,
    path: string,
    query: Record<string, string> = {},
  ): Promise<T> {
    if (!(WIKIMEDIA_API_HOSTS as readonly string[]).includes(host)) {
      throw new Error(`Host not allowed: ${host}`);
    }
    const url = new URL(`https://${host}${path}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);

    try {
      return await this.fetchFollowingSameHost<T>(url);
    } catch (err) {
      if (!(err instanceof NetworkError)) throw err;
      this.logger.warn(`${host}: network error, retrying once`);
      await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      try {
        return await this.fetchFollowingSameHost<T>(url);
      } catch (retryErr) {
        if (retryErr instanceof NetworkError)
          throw new BadGatewayException(WIKIMEDIA_UPSTREAM_ERROR);
        throw retryErr;
      }
    }
  }

  private async fetchFollowingSameHost<T>(start: URL): Promise<T> {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const res = await this.fetchOnce(url);
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        const next = location ? new URL(location, url) : undefined;
        // Same host and https only: never follow a redirect elsewhere.
        if (!next || next.host !== start.host || next.protocol !== 'https:') {
          this.logger.warn(`${start.host}: redirect to another host ignored`);
          throw new BadGatewayException(WIKIMEDIA_UPSTREAM_ERROR);
        }
        url = next;
        continue;
      }
      if (res.status === 404) throw new WikimediaNotFoundError();
      if (!res.ok) {
        this.logger.warn(`${start.host}: upstream responded ${res.status}`);
        throw new BadGatewayException(WIKIMEDIA_UPSTREAM_ERROR);
      }
      try {
        return (await res.json()) as T;
      } catch {
        this.logger.warn(`${start.host}: invalid JSON`);
        throw new BadGatewayException(WIKIMEDIA_UPSTREAM_ERROR);
      }
    }
    throw new BadGatewayException(WIKIMEDIA_UPSTREAM_ERROR);
  }

  private async fetchOnce(url: URL): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(url, {
        headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        this.logger.warn(`${url.host}: timed out after ${this.timeoutMs} ms`);
        throw new GatewayTimeoutException('Destination image provider timed out');
      }
      throw new NetworkError((err as Error)?.name ?? 'Error');
    } finally {
      clearTimeout(timer);
    }
  }
}

class NetworkError extends Error {}
