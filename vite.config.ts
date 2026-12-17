import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { promisify } from 'node:util'
import { gzip as gzipCb } from 'node:zlib'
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

const gzip = promisify(gzipCb)

const officePkg = join(import.meta.dirname, 'node_modules/@matbee/libreoffice-converter')
/** LibreOffice compiled to WebAssembly, for DOCX to PDF. Its version names the folder, so updates aren't mixed with old cached files. */
export const OFFICE_VERSION: string = JSON.parse(
  readFileSync(join(officePkg, 'package.json'), 'utf8'),
).version
const OFFICE_FILES: Record<string, string> = {
  'soffice.js': 'wasm/soffice.js',
  'soffice.wasm': 'wasm/soffice.wasm',
  'soffice.data': 'wasm/soffice.data',
  'browser.worker.js': 'dist/browser.worker.global.js',
}

/**
 * The LibreOffice files are big (about 250 MB), so they ship gzipped
 * (about 80 MB) to dist/office/<version>/ and the service worker unpacks them.
 * A files.json lists their sizes for the download progress bar. In
 * development they're served from node_modules, gzipped or not.
 */
function officeAssets(): Plugin {
  const prefix = `${BASE}office/${OFFICE_VERSION}/`
  const zipped = new Map<string, Promise<Buffer>>()
  const gz = (name: string) => {
    let p = zipped.get(name)
    if (!p) {
      p = gzip(readFileSync(join(officePkg, OFFICE_FILES[name])), { level: 1 })
      zipped.set(name, p)
    }
    return p
  }
  return {
    name: 'boxy-office-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(prefix)) return next()
        const rel = decodeURIComponent(path.slice(prefix.length))
        const name = rel.replace(/\.gz$/, '')
        if (rel === 'files.json') {
          void Promise.all(
            Object.keys(OFFICE_FILES).map(async (n) => ({ name: n, size: (await gz(n)).length })),
          ).then((files) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ version: OFFICE_VERSION, files }))
          })
          return
        }
        if (!(name in OFFICE_FILES)) return next()
        const type = name.endsWith('.wasm')
          ? 'application/wasm'
          : name.endsWith('.js')
            ? 'text/javascript'
            : 'application/octet-stream'
        if (rel.endsWith('.gz')) {
          void gz(name).then((body) => {
            res.setHeader('Content-Type', 'application/gzip')
            res.end(body)
          })
          return
        }
        res.setHeader('Content-Type', type)
        res.end(readFileSync(join(officePkg, OFFICE_FILES[name])))
      })
    },
    async generateBundle() {
      const files = await Promise.all(
        Object.entries(OFFICE_FILES).map(async ([name, from]) => {
          const source = await gzip(readFileSync(join(officePkg, from)), { level: 9 })
          this.emitFile({ type: 'asset', fileName: `office/${OFFICE_VERSION}/${name}.gz`, source })
          return { name, size: source.length }
        }),
      )
      this.emitFile({
        type: 'asset',
        fileName: `office/${OFFICE_VERSION}/files.json`,
        source: JSON.stringify({ version: OFFICE_VERSION, files }),
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Must match the repo name, or the site loads blank on GitHub Pages
  base: BASE,
  plugins: [react(), tailwindcss(), pdfjsAssets(), officeAssets()],
  define: { __OFFICE_VERSION__: JSON.stringify(OFFICE_VERSION) },
  // DOCX to PDF needs SharedArrayBuffer, which needs these headers. On GitHub
  // Pages the service worker (public/sw.js) adds them instead.
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  // The big chunks are image codecs (HEIC, AVIF) and pdf.js, loaded only when needed
  build: { chunkSizeWarningLimit: 4000 },
  // Packages that load their own .wasm file must not be pre-bundled by Vite,
  // or the .wasm can't be found in development
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@jsquash/avif', '@matbee/libreoffice-converter'],
  },
})
