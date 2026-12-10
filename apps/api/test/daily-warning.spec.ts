import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { capReachedWarning, OncePerDayWarning } from '../src/common/daily-warning';
import { LlmQuotaService } from '../src/llm/llm-quota.service';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import { DailyCap, DetailsLimitReachedError } from '../src/places/place-details.service';
import { LlmBotQuotaService } from '../src/telegram-agent/agent-usage';
import { stubConfig, TEST_GOOGLE_KEY } from './utils/google-test-helpers';

/** The warn lines written by the daily caps (context "DailyCap"). */
function capWarnings(spy: jest.SpyInstance): string[] {
  return spy.mock.calls.map(([message]) => String(message));
}

describe('Daily cap warnings (one warn line per cap per day)', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('OncePerDayWarning: once per day, again on a new day', () => {
    const w = new OncePerDayWarning('something');
    w.warn('2026-12-10');
    w.warn('2026-12-10');
    w.warn('2026-12-10');
    expect(capWarnings(warn)).toEqual(['something']);
    w.warn('2026-12-11');
    expect(capWarnings(warn)).toEqual(['something', 'something']);
  });

  it('capReachedWarning: names the cap and its limit', () => {
    capReachedWarning('GOOGLE_MAX_REQUESTS_PER_DAY', 150).warn('2026-12-10');
    expect(capWarnings(warn)).toEqual([
      'Daily cap reached: GOOGLE_MAX_REQUESTS_PER_DAY (limit 150)',
    ]);
  });

  it('DailyCap (details, photos, resolve, place search, autocomplete): warns once when reached', () => {
    const cap = new DailyCap(2, 'GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY');
    cap.consume();
    cap.consume();
    expect(warn).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i += 1) expect(() => cap.consume()).toThrow(DetailsLimitReachedError);
    expect(capWarnings(warn)).toEqual([
      'Daily cap reached: GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY (limit 2)',
    ]);
  });

  it('the shared Google cap warns once when reached', () => {
    const quota = new GoogleQuotaService(stubConfig({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' }));
    quota.consume();
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    expect(capWarnings(warn)).toEqual(['Daily cap reached: GOOGLE_MAX_REQUESTS_PER_DAY (limit 1)']);
  });

  it('the LLM cap warns once when reached', () => {
    const quota = new LlmQuotaService(stubConfig({ LLM_MAX_REQUESTS_PER_DAY: '1' }));
    quota.consume();
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    expect(capWarnings(warn)).toEqual(['Daily cap reached: LLM_MAX_REQUESTS_PER_DAY (limit 1)']);
  });

  it("the bot's LLM cap warns once a day, again the next day", () => {
    const quota = new LlmBotQuotaService(stubConfig({ LLM_BOT_MAX_REQUESTS_PER_DAY: '1' }));
    quota.now = () => new Date('2026-12-10T10:00:00Z');
    quota.consume();
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    quota.now = () => new Date('2026-12-11T10:00:00Z');
    quota.consume();
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);
    expect(capWarnings(warn)).toEqual([
      'Daily cap reached: LLM_BOT_MAX_REQUESTS_PER_DAY (limit 1)',
      'Daily cap reached: LLM_BOT_MAX_REQUESTS_PER_DAY (limit 1)',
    ]);
  });

  it('a missing server key: 503 with one warn line that names the setting only', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const config = stubConfig({});
    const client = new GoogleApiClient(config, new GoogleQuotaService(config));
    const call = () =>
      client.request({
        label: 'test',
        url: 'https://example.invalid',
        method: 'GET',
        keyIn: 'header',
      });
    await expect(call()).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(call()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(capWarnings(warn)).toEqual([
      'GOOGLE_MAPS_SERVER_KEY is not set: Google requests answer 503',
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never logs the key', async () => {
    const config = stubConfig({
      GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
      GOOGLE_MAX_REQUESTS_PER_DAY: '1',
    });
    const quota = new GoogleQuotaService(config);
    quota.consume();
    const client = new GoogleApiClient(config, quota);
    await expect(
      client.request({
        label: 'test',
        url: 'https://example.invalid',
        method: 'GET',
        keyIn: 'header',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TEST_GOOGLE_KEY);
  });
});
