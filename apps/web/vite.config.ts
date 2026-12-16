import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const target = process.env.API_PROXY ?? 'http://localhost:3000';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify('1.0.0') },
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': target, '/socket.io': { target, ws: true } } },
  test: { environment: 'jsdom', globals: true, include: ['src/**/*.spec.{ts,tsx}'] },
});
