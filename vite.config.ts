import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Must match the repo name, or the site loads blank on GitHub Pages
  base: '/boxy/',
  plugins: [react(), tailwindcss()],
  // The big chunks are image codecs (HEIC, AVIF) that load only when a file needs them
  build: { chunkSizeWarningLimit: 4000 },
  // Packages that load their own .wasm file must not be pre-bundled by Vite,
  // or the .wasm can't be found in development
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@jsquash/avif'] },
})
