import {
  dateRange,
  MAX_TRIP_OPTIONS,
  orderTrips,
  parseTripCallback,
  selectTripForChat,
  tripCallbackData,
  tripLabel,
  tripsSpanYears,
} from '../src/telegram/telegram-trips';

let ids = 0;
const trip = (start: string, end: string, city = 'תל אביב', country = 'ישראל') => {
  ids += 1;
  return {
    _id: ids.toString(16).padStart(24, '0'),
    destinationCity: city,
    destinationCountry: country,
    startDate: new Date(`${start}T00:00:00Z`),
    endDate: new Date(`${end}T00:00:00Z`),
  };
};
const TODAY = '2026-12-05';

describe('selectTripForChat (unit)', () => {
  it('none without trips', () => {
    expect(selectTripForChat([], null, TODAY)).toEqual({ kind: 'none' });
    expect(selectTripForChat([], 'abc', TODAY)).toEqual({ kind: 'none' });
  });

  it('the only trip, with or without a selection', () => {
    const only = trip('2026-12-01', '2026-12-03');
    expect(selectTripForChat([only], null, TODAY)).toEqual({ kind: 'selected', trip: only });
    expect(selectTripForChat([only], 'f'.repeat(24), TODAY)).toEqual({
      kind: 'selected',
      trip: only,
    });
  });

  it('a valid selection among several trips', () => {
    const a = trip('2026-12-01', '2026-12-10');
    const b = trip('2027-01-01', '2027-01-05');
    expect(selectTripForChat([a, b], b._id, TODAY)).toEqual({ kind: 'selected', trip: b });
  });

  it('asks again when the selection is stale (deleted or not the user trip)', () => {
    const a = trip('2026-12-01', '2026-12-10');
    const b = trip('2027-01-01', '2027-01-05');
    for (const stale of ['e'.repeat(24), null, undefined, '']) {
      const result = selectTripForChat([a, b], stale, TODAY);
      expect(result.kind).toBe('choose');
    }
  });

  it('orders: today first, then upcoming by start, then past by most recent', () => {
    const past1 = trip('2026-06-01', '2026-06-05');
    const past2 = trip('2026-10-01', '2026-10-05');
    const now = trip('2026-12-01', '2026-12-10');
    const next1 = trip('2027-03-01', '2027-03-02');
    const next2 = trip('2027-01-10', '2027-01-12');
    const result = selectTripForChat([past1, next1, now, past2, next2], null, TODAY);
    expect(result).toEqual({ kind: 'choose', options: [now, next2, next1, past2, past1] });
  });

  it('puts the latest-starting trip first when several include today', () => {
    const long = trip('2026-12-01', '2026-12-20');
    const inside = trip('2026-12-04', '2026-12-06');
    expect(orderTrips([long, inside], TODAY)).toEqual([inside, long]);
  });

  it('offers at most 8 trips', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      trip(`2027-0${(i % 9) + 1}-01`, `2027-0${(i % 9) + 1}-02`),
    );
    const result = selectTripForChat(many, null, TODAY);
    expect(result.kind === 'choose' && result.options).toHaveLength(MAX_TRIP_OPTIONS);
  });
});

describe('trip labels (unit)', () => {
  it('city, country and the date range', () => {
    expect(tripLabel(trip('2026-12-10', '2026-12-12'), false)).toBe('תל אביב, ישראל · 10–12.12');
  });

  it('formats ranges across months, one-day trips and the year', () => {
    expect(dateRange(trip('2026-11-28', '2026-12-02'), false)).toBe('28.11–2.12');
    expect(dateRange(trip('2026-12-10', '2026-12-10'), false)).toBe('10.12');
    expect(dateRange(trip('2026-12-10', '2026-12-12'), true)).toBe('10–12.12.2026');
    expect(dateRange(trip('2026-11-28', '2026-12-02'), true)).toBe('28.11–2.12.2026');
    expect(dateRange(trip('2026-12-28', '2027-01-02'), true)).toBe('28.12.2026–2.1.2027');
  });

  it('shows the year only when the trips span different years', () => {
    const a = trip('2026-12-01', '2026-12-03');
    const b = trip('2026-06-01', '2026-06-03');
    const c = trip('2027-01-01', '2027-01-03');
    expect(tripsSpanYears([a, b])).toBe(false);
    expect(tripsSpanYears([a, c])).toBe(true);
    expect(tripsSpanYears([trip('2026-12-30', '2027-01-02')])).toBe(true);
    expect(tripLabel(a, tripsSpanYears([a, c]))).toBe('תל אביב, ישראל · 1–3.12.2026');
  });

  it('builds and reads trip button data under 64 bytes', () => {
    const data = tripCallbackData('0123456789abcdef01234567');
    expect(data).toBe('t:0123456789abcdef01234567');
    expect(Buffer.byteLength(data)).toBeLessThan(64);
    expect(parseTripCallback(data)).toBe('0123456789abcdef01234567');
    expect(parseTripCallback('t:nope')).toBeNull();
    expect(parseTripCallback('d:0123456789abcdef01234567:1')).toBeNull();
  });
});
