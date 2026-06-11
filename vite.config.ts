import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { execSync } from 'child_process'

const gitHash = (() => {
  if (process.env.GIT_SHA) return process.env.GIT_SHA.slice(0, 7)
  try { return execSync('git rev-parse --short HEAD').toString().trim() }
  catch { return 'dev' }
})()

export default defineConfig(({ command }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(gitHash),
  },
  plugins: [
    react(),
    // Self-signed HTTPS only for the dev server (LAN testing); not for builds.
    ...(command === 'serve' ? [basicSsl()] : []),
    VitePWA({
      registerType: 'prompt',
      // Serve the service worker in `npm run dev` too, so install is testable locally.
      devOptions: { enabled: true, type: 'module', navigateFallback: 'index.html' },
      manifest: {
        id: '/',
        name: 'EPUB Reader',
        short_name: 'Reader',
        description: 'Read-along EPUB3 reader with audio sync',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        background_color: '#181825',
        theme_color: '#181825',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  server: { port: 5174, host: true },
}))
