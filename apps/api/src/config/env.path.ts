import { join } from 'node:path';

/**
 * Absolute path to the repo-root .env file.
 * Works from both src/ (dev, tests) and dist/ (build), since both sit
 * four levels below the repo root: <root>/apps/api/{src|dist}/config.
 */
export const ROOT_ENV_PATH = join(__dirname, '..', '..', '..', '..', '.env');
