import { execSync } from 'node:child_process';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// The commit date, so that the same commit always gives the same files.
let version = ''; try { version = execSync('git log -1 --format=%cI', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a git checkout */ }

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) },
  base: './', // works at a domain root or in a sub-folder
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Draft Coach for MLBB', short_name: 'Draft Coach', id: './', start_url: './', scope: './', display: 'standalone',
        description: 'Practise and plan Mobile Legends drafts with current patch data, counters and builds.',
        background_color: '#111416', theme_color: '#111416', categories: ['games', 'utilities'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Hero data, portraits and item icons are all stored on install, so the app works fully offline.
        globPatterns: ['**/*.{js,css,html,json,webp,png,svg,woff2}'],
        globIgnores: ['**/node_modules/**/*', 'img/pick/**'], // packed into src/live/reader.webp
        maximumFileSizeToCacheInBytes: 5_000_000,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
