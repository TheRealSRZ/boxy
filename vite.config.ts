import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Must match the repo name, or the site loads blank on GitHub Pages
  base: '/boxy/',
  plugins: [react(), tailwindcss()],
  // ffmpeg.wasm must not be pre-bundled by Vite
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
})
