import { defineConfig } from 'vite'

export default defineConfig({
  base: '/impulse-arena/',
  server: { host: true },
  preview: { host: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
})
