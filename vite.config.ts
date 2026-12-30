import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {UPPA_PLATFORM_VERSION} from './src/config/appVersion.ts';

export default defineConfig(({command}) => {
  const buildId =
    command === 'build'
      ? `${UPPA_PLATFORM_VERSION}-${Date.now().toString(36)}`
      : `${UPPA_PLATFORM_VERSION}-dev`;

  return {
    define: {
      __UPPA_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon-32x32.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'assets/aistudio/UPPA_APP_PWA_31a9c78c.jpeg',
        ],
        manifest: {
          id: '/',
          name: 'UPPA – Comunidad de Transporte Zárate ↔ Campana',
          short_name: 'UPPA',
          description:
            'Plataforma comunitaria de movilidad en tiempo real para Zárate, Campana, Lima, Escobar y Luján con mapa interactivo, asistente de voz y red de respaldo.',
          lang: 'es-AR',
          theme_color: '#0C121E',
          background_color: '#0C121E',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          categories: ['navigation', 'travel', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Mapa en vivo',
              short_name: 'Mapa',
              description: 'Abrir el mapa interactivo de recorridos',
              url: '/?tab=map',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Asistente de voz',
              short_name: 'Asistente',
              description: 'Consultar tránsito, eventos y viajes compartidos',
              url: '/?tab=ccv',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Taxis & Motos',
              short_name: 'Taxis',
              description: 'Pedir o prestar transporte alternativo',
              url: '/?tab=taxi',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Chat Comunitario',
              short_name: 'Chat',
              description: 'Ver mensajes y avisos de la línea',
              url: '/?tab=chat',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: [
            '**/node_modules/**/*',
            'version.json',
            'google*.html',
            'robots.txt',
            'sitemap.xml',
            'assets/aistudio/**/*',
          ],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/version\.json$/,
            /^\/google.*\.html$/,
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
          ],
          runtimeCaching: [
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/api/') || url.pathname === '/version.json',
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/unpkg\.com\/leaflet@.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'leaflet-assets-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
      {
        name: 'uppa-version-manifest',
        closeBundle() {
          if (command !== 'build') return;
          const distDir = path.resolve('dist');
          try {
            fs.mkdirSync(distDir, { recursive: true });
            fs.writeFileSync(
              path.join(distDir, 'version.json'),
              JSON.stringify(
                {
                  version: UPPA_PLATFORM_VERSION,
                  buildId,
                  builtAt: new Date().toISOString(),
                },
                null,
                2
              ),
              'utf8'
            );
          } catch {}
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react-dom/') || id.includes('/react/')) return 'vendor-react';
            if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'vendor-firebase';
            if (id.includes('/leaflet/')) return 'vendor-leaflet';
            if (id.includes('/three/') || id.includes('/@react-three/')) return 'vendor-three';
            if (id.includes('/gsap/') || id.includes('/motion/') || id.includes('/framer-motion/') || id.includes('/lottie-react/')) {
              return 'vendor-anim';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      strictPort: true,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
