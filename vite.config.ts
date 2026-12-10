import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Dev server only: the production server replaces __SITE_URL__ at request time (see server/services/indexHtml.ts). */
const devSiteUrl = (): Plugin => ({
  name: 'dev-site-url',
  apply: 'serve',
  transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', process.env.SITE_URL || 'http://localhost:3000'),
});

export default defineConfig(({ mode }) => ({
  plugins: [
    devSiteUrl(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.png', 'icon-512.png'],
      manifest: false, // We already have manifest.json in public/
      devOptions: {
        enabled: false,
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp}'],
        navigateFallbackDenylist: [/^\/api/, /^\/sitemap\.xml$/, /^\/robots\.txt$/, /^\/llms\.txt$/],
        importScripts: ['/push-sw.js'],
        cleanupOutdatedCaches: true
      }
    })
  ],
  server: {
    allowedHosts: true,
  },
  esbuild: {
    drop: mode === 'production' ? ['console', 'debugger'] : [],
    legalComments: 'none',
  },
  build: {
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom', 'react-helmet-async'],
          icons: ['lucide-react'],
        }
      }
    }
  }
}))
