import { validateEnv } from '../src/config/env.validation';

const base = { MONGODB_URI: 'mongodb://localhost/test', JWT_SECRET: 'x' };

describe('validateEnv: places settings (unit)', () => {
  it('accepts no places settings at all (fake by default)', () => {
    expect(() => validateEnv(base)).not.toThrow();
  });

  it('accepts PLACES_PROVIDER=fake without a key', () => {
    expect(() => validateEnv({ ...base, PLACES_PROVIDER: 'fake' })).not.toThrow();
  });

  it('accepts PLACES_PROVIDER=google with a key', () => {
    expect(() =>
      validateEnv({ ...base, PLACES_PROVIDER: 'google', GOOGLE_MAPS_SERVER_KEY: 'k' }),
    ).not.toThrow();
  });

  it.each([undefined, '', '   '])(
    'fails with a clear message when PLACES_PROVIDER=google and the key is %p',
    (key) => {
      expect(() =>
        validateEnv({ ...base, PLACES_PROVIDER: 'google', GOOGLE_MAPS_SERVER_KEY: key }),
      ).toThrow(/PLACES_PROVIDER=google needs GOOGLE_MAPS_SERVER_KEY/);
    },
  );

  it('rejects an unknown PLACES_PROVIDER', () => {
    expect(() => validateEnv({ ...base, PLACES_PROVIDER: 'geoapify' })).toThrow(
      /PLACES_PROVIDER must be one of: fake, google/,
    );
  });

  it.each(['0', '-5', '1.5', 'many'])('rejects GOOGLE_MAX_REQUESTS_PER_DAY=%p', (cap) => {
    expect(() => validateEnv({ ...base, GOOGLE_MAX_REQUESTS_PER_DAY: cap })).toThrow(
      /GOOGLE_MAX_REQUESTS_PER_DAY/,
    );
  });

  it('accepts a positive GOOGLE_MAX_REQUESTS_PER_DAY', () => {
    expect(() => validateEnv({ ...base, GOOGLE_MAX_REQUESTS_PER_DAY: '50' })).not.toThrow();
  });

  it('rejects a non-boolean GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS', () => {
    expect(() => validateEnv({ ...base, GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'yes' })).toThrow(
      /GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS/,
    );
  });
});
