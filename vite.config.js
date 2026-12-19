import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': API,
      '/p': API,
      '/ws': { target: API, ws: true },
      '/wisp': { target: API, ws: true },
      '/scramjet': API,
      '/controller': API,
      '/epoxy': API,
      '/sw.js': API,
    },
  },
});
