import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/// The web console: a static site served on the same origin as the API, which answers under /v1.
/// In development, /v1 is passed to the server on port 3000.
export default defineConfig({
  plugins: [react()],
  server: { port: 5175, strictPort: true, proxy: { '/v1': 'http://localhost:3000' } },
  build: { target: 'es2022', sourcemap: false },
});
