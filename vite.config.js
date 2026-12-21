import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxy = {
    '/directus': {
      target: env.DIRECTUS_URL || 'http://127.0.0.1:8055',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/directus/, ''),
      configure: (proxyServer) => {
        proxyServer.on('proxyReq', (proxyReq) => {
          if (env.DIRECTUS_TOKEN) {
            proxyReq.setHeader('Authorization', `Bearer ${env.DIRECTUS_TOKEN}`);
          }
        });
      },
    },
  };

  return {
    server: {
      allowedHosts: ['rpi4.orthrus-betelgeuse.ts.net'],
      proxy,
    },
    preview: {
      allowedHosts: ['rpi4.orthrus-betelgeuse.ts.net'],
      proxy,
    },
  };
});
