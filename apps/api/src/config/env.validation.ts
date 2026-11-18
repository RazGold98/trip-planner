/**
 * Validates environment variables at startup (fail fast).
 * Called by ConfigModule before the app boots.
 */
export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const uri = config.MONGODB_URI;

  if (typeof uri !== 'string' || uri.trim() === '') {
    throw new Error(
      [
        'MONGODB_URI is missing or empty.',
        'חסר המשתנה MONGODB_URI (או שהוא ריק).',
        'Fill it in the root .env file (see .env.example) and restart the server.',
        'יש למלא אותו בקובץ ‎.env‎ בתיקיית השורש של הפרויקט (ראה ‎.env.example‎) ולהפעיל מחדש.',
      ].join('\n'),
    );
  }

  return config;
}
