import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const proxy = { '/api': 'http://127.0.0.1:8071' }
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      manifest: {
        name: 'Intersect Field Sales',
        short_name: 'Intersect',
        theme_color: '#5336ce',
        icons: [{ src: '/mark.svg', sizes: 'any', type: 'image/svg+xml' }],
      },
      workbox: {
        globPatterns: ['**/*.{css,js,html,svg,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        clientsClaim: true,
      },
    }),
  ],
  server: { proxy },
  preview: { proxy },
})
