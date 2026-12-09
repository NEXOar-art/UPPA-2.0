import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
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
