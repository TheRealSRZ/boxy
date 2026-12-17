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

const ffmpegPkg = join(import.meta.dirname, 'node_modules/@ffmpeg/core')
const ffmpegMtPkg = join(import.meta.dirname, 'node_modules/@ffmpeg/core-mt')
/** ffmpeg compiled to WebAssembly, for the audio/video converter */
export const FFMPEG_VERSION: string = JSON.parse(
  readFileSync(join(ffmpegPkg, 'package.json'), 'utf8'),
).version

interface Packed {
  /** Folder under the site, like office: files are served from office/<version>/ */
  dir: string
  version: string
  pkg: string
  /** Served name → path inside the package */
  files: Record<string, string>
}

const PACKED: Packed[] = [
  {
    dir: 'office',
    version: OFFICE_VERSION,
    pkg: officePkg,
    files: {
      'soffice.js': 'wasm/soffice.js',
      'soffice.wasm': 'wasm/soffice.wasm',
      'soffice.data': 'wasm/soffice.data',
      'browser.worker.js': 'dist/browser.worker.global.js',
    },
  },
  {
    dir: 'ffmpeg',
    version: FFMPEG_VERSION,
    pkg: ffmpegPkg,
    files: {
      'ffmpeg-core.js': 'dist/esm/ffmpeg-core.js',
      'ffmpeg-core.wasm': 'dist/esm/ffmpeg-core.wasm',
    },
  },
  {
    // The multithreaded build, used on cross-origin isolated pages
    dir: 'ffmpeg-mt',
    version: JSON.parse(readFileSync(join(ffmpegMtPkg, 'package.json'), 'utf8')).version,
    pkg: ffmpegMtPkg,
    files: {
      'ffmpeg-core.js': 'dist/esm/ffmpeg-core.js',
      'ffmpeg-core.wasm': 'dist/esm/ffmpeg-core.wasm',
      'ffmpeg-core.worker.js': 'dist/esm/ffmpeg-core.worker.js',
    },
  },
]

/**
 * Big WebAssembly programs (LibreOffice is about 250 MB, ffmpeg 32 MB) ship
 * gzipped to dist/<dir>/<version>/ and the service worker unpacks them. A
 * files.json lists their sizes for the download progress bar. In development
 * they're served from node_modules, gzipped or not.
 */
function packedAssets(packs: Packed[]): Plugin {
  const zipped = new Map<string, Promise<Buffer>>()
  const gz = (pack: Packed, name: string) => {
    const key = `${pack.dir}/${name}`
    let p = zipped.get(key)
    if (!p) {
      p = gzip(readFileSync(join(pack.pkg, pack.files[name])), { level: 1 })
      zipped.set(key, p)
    }
    return p
  }
  return {
    name: 'boxy-packed-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        const pack = packs.find((p) => path.startsWith(`${BASE}${p.dir}/${p.version}/`))
        if (!pack) return next()
        const rel = decodeURIComponent(path.slice(`${BASE}${pack.dir}/${pack.version}/`.length))
        // Workers started from these files must be isolated too
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        const name = rel.replace(/\.gz$/, '')
        if (rel === 'files.json') {
          void Promise.all(
            Object.keys(pack.files).map(async (n) => ({
              name: n,
              size: (await gz(pack, n)).length,
            })),
          ).then((files) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ version: pack.version, files }))
          })
          return
        }
        if (!(name in pack.files)) return next()
        const type = name.endsWith('.wasm')
          ? 'application/wasm'
          : name.endsWith('.js')
            ? 'text/javascript'
            : 'application/octet-stream'
        if (rel.endsWith('.gz')) {
          void gz(pack, name).then((body) => {
            res.setHeader('Content-Type', 'application/gzip')
            res.end(body)
          })
          return
        }
        res.setHeader('Content-Type', type)
        res.end(readFileSync(join(pack.pkg, pack.files[name])))
      })
    },
    async generateBundle() {
      for (const pack of packs) {
        const folder = `${pack.dir}/${pack.version}`
        const files = await Promise.all(
          Object.entries(pack.files).map(async ([name, from]) => {
            const source = await gzip(readFileSync(join(pack.pkg, from)), { level: 9 })
            this.emitFile({ type: 'asset', fileName: `${folder}/${name}.gz`, source })
            return { name, size: source.length }
          }),
        )
        this.emitFile({
          type: 'asset',
          fileName: `${folder}/files.json`,
          source: JSON.stringify({ version: pack.version, files }),
        })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Must match the repo name, or the site loads blank on GitHub Pages
  base: BASE,
  plugins: [react(), tailwindcss(), pdfjsAssets(), packedAssets(PACKED)],
  define: {
    __OFFICE_VERSION__: JSON.stringify(OFFICE_VERSION),
    __FFMPEG_VERSION__: JSON.stringify(FFMPEG_VERSION),
    __FFMPEG_MT_VERSION__: JSON.stringify(PACKED[2].version),
  },
  // DOCX to PDF and threaded ffmpeg need SharedArrayBuffer, which needs these headers. On GitHub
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
