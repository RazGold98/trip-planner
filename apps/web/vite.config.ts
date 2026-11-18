import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const DEFAULT_API_URL = 'http://localhost:3000';

// The browser calls /api/* on the Vite dev server, which forwards to the API.
// Same origin in the browser = no CORS setup needed on the API during development.
//   /api/auth/login  ->  ${VITE_API_URL}/auth/login
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiUrl = env.VITE_API_URL || DEFAULT_API_URL;

  return {
    plugins: [react()],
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
