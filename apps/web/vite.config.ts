import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';

// As rotas da API não têm prefixo: o proxy remove `/api` (ver ARCHITECTURE.md).
const apiProxy: Record<string, ProxyOptions> = {
  '/api': {
    target: process.env.API_PROXY_TARGET ?? 'http://localhost:8080',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, ''),
  },
};

/**
 * Preload da fonte da interface (Instrument Sans, subset latino) no build.
 * Source Serif 4 e JetBrains Mono carregam sob demanda, quando usadas.
 */
function preloadInterfaceFont(): Plugin {
  return {
    name: 'preload-interface-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const font = Object.keys(ctx.bundle ?? {}).find((file) =>
          /instrument-sans-latin-wght-normal-.*\.woff2$/.test(file),
        );
        if (!font) return [];
        return [
          {
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `/${font}`,
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
            },
            injectTo: 'head',
          },
        ];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadInterfaceFont()],
  resolve: { tsconfigPaths: true },
  server: { port: 5173, proxy: apiProxy },
  preview: { port: 4173, proxy: apiProxy },
  build: {
    manifest: true,
    // O limite real do bundle inicial (250 KB gzip) é verificado por
    // scripts/check-bundle.mjs; o aviso do Vite é sobre o tamanho sem gzip.
    chunkSizeWarningLimit: 800,
  },
});
