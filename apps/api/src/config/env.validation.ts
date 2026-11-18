/**
 * Validates environment variables at startup (fail fast).
 * Called by ConfigModule before the app boots.
 */
const REQUIRED_KEYS = ['MONGODB_URI', 'JWT_SECRET'] as const;

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const missing = REQUIRED_KEYS.filter((key) => {
    const value = config[key];
    return typeof value !== 'string' || value.trim() === '';
  });

  if (missing.length > 0) {
    const list = missing.join(', ');
    throw new Error(
      [
        `Missing or empty environment variables: ${list}`,
        `חסרים משתני סביבה (או שהם ריקים): ${list}`,
        'Fill them in the root .env file (see .env.example) and restart the server.',
        'יש למלא אותם בקובץ ‎.env‎ בתיקיית השורש של הפרויקט (ראה ‎.env.example‎) ולהפעיל מחדש.',
      ].join('\n'),
    );
  }

  return config;
}
