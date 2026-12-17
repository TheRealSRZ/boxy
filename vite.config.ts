import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const BASE = '/boxy/'

/**
 * pdf.js fetches some files only when a PDF needs them: CMaps for Asian text,
 * the 14 standard fonts, colour profiles, and wasm image decoders. Serve them
 * from node_modules in development and copy them to dist/pdfjs/ on build.
 */
function pdfjsAssets(): Plugin {
  const root = join(import.meta.dirname, 'node_modules/pdfjs-dist')
  const dirs = ['cmaps', 'standard_fonts', 'iccs', 'wasm']
  const prefix = `${BASE}pdfjs/`
  return {
    name: 'boxy-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(prefix)) return next()
        const rel = normalize(decodeURIComponent(path.slice(prefix.length)))
        if (!dirs.includes(rel.split(/[\\/]/)[0]) || rel.includes('..')) return next()
        try {
          const body = readFileSync(join(root, rel))
          if (rel.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
          res.end(body)
        } catch {
          next()
        }
      })
    },
    generateBundle() {
      for (const dir of dirs)
        for (const name of readdirSync(join(root, dir))) {
          const file = join(root, dir, name)
          if (!statSync(file).isFile()) continue
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${dir}/${name}`,
            source: readFileSync(file),
          })
        }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Must match the repo name, or the site loads blank on GitHub Pages
  base: BASE,
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  // The big chunks are image codecs (HEIC, AVIF) and pdf.js, loaded only when needed
  build: { chunkSizeWarningLimit: 4000 },
  // Packages that load their own .wasm file must not be pre-bundled by Vite,
  // or the .wasm can't be found in development
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@jsquash/avif'] },
})
