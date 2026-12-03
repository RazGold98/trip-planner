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

describe('validateEnv: production and server settings (unit)', () => {
  const STRONG_SECRET = 'a'.repeat(32);
  const prod = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://cluster.example/trip',
    JWT_SECRET: STRONG_SECRET,
    PLACES_PROVIDER: 'fake',
    LLM_PROVIDER: 'fake',
    ALLOW_REGISTRATION: 'false',
    DESTINATION_IMAGES: 'off',
  };
  const message = (env: Record<string, unknown>): string => {
    try {
      validateEnv(env);
    } catch (err) {
      return (err as Error).message;
    }
    return '';
  };

  it('accepts a complete production env', () => {
    expect(() => validateEnv(prod)).not.toThrow();
  });

  it('still requires MONGODB_URI in production', () => {
    expect(message({ ...prod, MONGODB_URI: '' })).toMatch(/MONGODB_URI/);
  });

  it('rejects a JWT_SECRET shorter than 32 characters in production, without printing it', () => {
    const msg = message({ ...prod, JWT_SECRET: 'short-but-secret-value' });
    expect(msg).toMatch(/JWT_SECRET must be at least 32 characters/);
    expect(msg).not.toContain('short-but-secret-value');
  });

  it('allows a short JWT_SECRET outside production (dev and tests)', () => {
    expect(() => validateEnv({ ...prod, NODE_ENV: 'development', JWT_SECRET: 'x' })).not.toThrow();
  });

  it.each(['PLACES_PROVIDER', 'LLM_PROVIDER', 'ALLOW_REGISTRATION', 'DESTINATION_IMAGES'])(
    'requires %s to be set explicitly in production',
    (key) => {
      const env: Record<string, unknown> = { ...prod };
      delete env[key];
      expect(message(env)).toMatch(new RegExp(`${key} must be set explicitly in production`));
    },
  );

  it('lists every production problem at once', () => {
    const msg = message({ NODE_ENV: 'production', MONGODB_URI: 'm', JWT_SECRET: 'x' });
    expect(msg).toMatch(/JWT_SECRET/);
    expect(msg).toMatch(/PLACES_PROVIDER/);
    expect(msg).toMatch(/LLM_PROVIDER/);
    expect(msg).toMatch(/ALLOW_REGISTRATION/);
  });

  it('accepts ALLOW_REGISTRATION true/false only', () => {
    expect(() => validateEnv({ ...base, ALLOW_REGISTRATION: 'true' })).not.toThrow();
    expect(() => validateEnv({ ...base, ALLOW_REGISTRATION: 'false' })).not.toThrow();
    expect(message({ ...base, ALLOW_REGISTRATION: 'no' })).toMatch(/ALLOW_REGISTRATION/);
  });

  it('accepts a list of CORS origins and rejects paths or junk', () => {
    expect(() =>
      validateEnv({ ...base, CORS_ORIGINS: 'https://a.example.com, http://localhost:5173' }),
    ).not.toThrow();
    expect(message({ ...base, CORS_ORIGINS: 'https://a.example.com/app' })).toMatch(/CORS_ORIGINS/);
    expect(message({ ...base, CORS_ORIGINS: '*' })).toMatch(/CORS_ORIGINS/);
  });

  it('rejects a non-positive AUTH_RATE_LIMIT_PER_MINUTE', () => {
    expect(message({ ...base, AUTH_RATE_LIMIT_PER_MINUTE: '0' })).toMatch(
      /AUTH_RATE_LIMIT_PER_MINUTE/,
    );
  });
});

describe('validateEnv: TRUST_PROXY_HOPS (unit)', () => {
  it('accepts a positive whole number and rejects others', () => {
    expect(() => validateEnv({ ...base, TRUST_PROXY_HOPS: '2' })).not.toThrow();
    expect(() => validateEnv({ ...base, TRUST_PROXY_HOPS: '0' })).toThrow(/TRUST_PROXY_HOPS/);
  });
});

describe('validateEnv: destination images (unit)', () => {
  it('accepts off, or wikimedia with an email or URL contact', () => {
    expect(() => validateEnv({ ...base, DESTINATION_IMAGES: 'off' })).not.toThrow();
    expect(() =>
      validateEnv({
        ...base,
        DESTINATION_IMAGES: 'wikimedia',
        DESTINATION_IMAGES_CONTACT: 'ops@example.com',
      }),
    ).not.toThrow();
    expect(() =>
      validateEnv({
        ...base,
        DESTINATION_IMAGES: 'wikimedia',
        DESTINATION_IMAGES_CONTACT: 'https://example.com/contact',
      }),
    ).not.toThrow();
  });

  it('rejects an unknown provider', () => {
    expect(() => validateEnv({ ...base, DESTINATION_IMAGES: 'unsplash' })).toThrow(
      /DESTINATION_IMAGES/,
    );
  });

  it('needs a contact with wikimedia, without printing the value', () => {
    let message = '';
    try {
      validateEnv({
        ...base,
        DESTINATION_IMAGES: 'wikimedia',
        DESTINATION_IMAGES_CONTACT: 'not-a-contact',
      });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/DESTINATION_IMAGES_CONTACT/);
    expect(message).not.toContain('not-a-contact');
  });

  it('must be set explicitly in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'm',
        JWT_SECRET: 'a'.repeat(32),
        PLACES_PROVIDER: 'fake',
        LLM_PROVIDER: 'fake',
        ALLOW_REGISTRATION: 'false',
      }),
    ).toThrow(/DESTINATION_IMAGES must be set explicitly in production/);
  });
});
