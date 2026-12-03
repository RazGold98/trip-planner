import { createRequire } from 'node:module';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const DEFAULT_API_URL = 'http://localhost:3000';

// Where npm put flag-icons (hoisted or not); src/utils/flag-urls.ts globs its SVGs.
const flagIconsDir = path.dirname(
  createRequire(import.meta.url).resolve('flag-icons/package.json'),
);

// The browser calls /api/* on the Vite dev server, which forwards to the API.
// Same origin in the browser = no CORS setup needed on the API during development.
//   /api/auth/login  ->  ${VITE_API_URL}/auth/login
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiUrl = env.VITE_API_URL || DEFAULT_API_URL;

  return {
    plugins: [react()],
    resolve: {
      alias: { '@flag-icons': flagIconsDir },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: apiUrl,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
