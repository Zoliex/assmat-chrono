import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    allowedHosts: ['rpi4.orthrus-betelgeuse.ts.net'],
  },
  preview: {
    allowedHosts: ['rpi4.orthrus-betelgeuse.ts.net'],
  },
});
