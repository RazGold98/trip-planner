import { summarizeFiltered, verifyPlace } from '../src/places/place-verification';

const ok = { id: 'g1', name: 'Museum', lat: 41.9, lng: 12.5, businessStatus: 'OPERATIONAL' };

describe('verifyPlace (unit)', () => {
  it('verifies a place with id, name, coordinates and OPERATIONAL status', () => {
    expect(verifyPlace(ok)).toEqual({ verified: true });
  });

  it.each([
    ['CLOSED_PERMANENTLY', 'CLOSED_PERMANENTLY'],
    ['CLOSED_TEMPORARILY', 'CLOSED_TEMPORARILY'],
    [undefined, 'STATUS_UNKNOWN'],
    ['', 'STATUS_UNKNOWN'],
    ['BUSINESS_STATUS_UNSPECIFIED', 'STATUS_UNKNOWN'],
    ['FUTURE_OPENING', 'STATUS_UNKNOWN'],
    ['operational', 'STATUS_UNKNOWN'],
  ])('businessStatus %s -> %s', (businessStatus, reason) => {
    expect(verifyPlace({ ...ok, businessStatus })).toEqual({ verified: false, reason });
  });

  it.each([
    ['no id', { id: undefined }],
    ['blank id', { id: '  ' }],
    ['no name', { name: undefined }],
    ['blank name', { name: ' ' }],
    ['no latitude', { lat: undefined }],
    ['no longitude', { lng: undefined }],
    ['NaN coordinates', { lat: Number.NaN }],
  ])('%s -> MISSING_DATA, even when OPERATIONAL', (_label, change) => {
    expect(verifyPlace({ ...ok, ...change })).toEqual({ verified: false, reason: 'MISSING_DATA' });
  });

  it('reports missing data before the status', () => {
    expect(verifyPlace({ ...ok, name: '', businessStatus: 'CLOSED_PERMANENTLY' })).toEqual({
      verified: false,
      reason: 'MISSING_DATA',
    });
  });
});

describe('summarizeFiltered (unit)', () => {
  it('counts by reason, a repeated id once, places without id each', () => {
    expect(
      summarizeFiltered([
        { id: 'a', reason: 'CLOSED_PERMANENTLY' },
        { id: 'a', reason: 'CLOSED_PERMANENTLY' },
        { id: 'b', reason: 'CLOSED_TEMPORARILY' },
        { id: 'c', reason: 'STATUS_UNKNOWN' },
        { reason: 'MISSING_DATA' },
        { reason: 'MISSING_DATA' },
      ]),
    ).toEqual({
      total: 5,
      byReason: { closedPermanently: 1, closedTemporarily: 1, unknown: 1, missingData: 2 },
    });
    expect(summarizeFiltered([]).total).toBe(0);
  });
});
