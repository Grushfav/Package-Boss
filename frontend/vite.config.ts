import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export default defineConfig({
  // Load VITE_* from the repo-root .env shared with Flask/Express.
  envDir: repoRoot,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'favicon.ico',
        'favicon-96x96.png',
        'apple-touch-icon.png',
        'logo.svg',
        'logo-bw.svg',
        'icon-192.png',
        'icon-512.png',
        'og-image.png',
        'email-logo.png',
      ],
      manifest: {
        name: 'Package Boss',
        short_name: 'Package Boss',
        description: 'Domestic & International Shipping — Ship Smart. Ship Easy.',
        theme_color: '#EAB308',
        background_color: '#0A0A0A',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /^\/api\/rates(?:\/|$)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\/admin\/stats(?:\/|$)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\/me\/dashboard(?:\/|$)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\/me\/packages(?:\/|$)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\/(?:me|staff|admin|warehouse)(?:\/|$)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/api\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              expiration: { maxEntries: 50, maxAgeSeconds: 300 },
              networkTimeoutSeconds: 10,
            },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': {
        // wrangler dev serves the Worker on 8787. Node Express remains available on 5001.
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
})