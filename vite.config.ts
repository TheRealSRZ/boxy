import { createHash } from 'node:crypto'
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

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/** The id the app imports the packed files' hashes from (see src/lib/packedFiles.ts) */
const HASHES_ID = 'virtual:boxy-packed'

/**
 * Big WebAssembly programs (LibreOffice is about 250 MB, ffmpeg 32 MB) ship
 * gzipped to dist/<dir>/<version>/ and the service worker unpacks them. A
 * files.json lists their sizes for the download progress bar. In development
 * they're served from node_modules, gzipped or not.
 *
 * Their SHA-256 hashes are built into the app (virtual:boxy-packed) and the
 * service worker, which both refuse a file that doesn't match: Cache Storage
 * is shared with every other site on the same origin, so a cached copy can't
 * be trusted on its own.
 */
function packedAssets(packs: Packed[]): Plugin {
  // Development: gzipped quickly, on demand
  const quick = new Map<string, Promise<Buffer>>()
  const gz = (pack: Packed, name: string) => {
    const key = `${pack.dir}/${name}`
    let p = quick.get(key)
    if (!p) {
      p = gzip(readFileSync(join(pack.pkg, pack.files[name])), { level: 1 })
      quick.set(key, p)
    }
    return p
  }
  // Build: gzipped once, smallest size, with hashes of both forms
  let built: Promise<{ path: string; name: string; source: Buffer; hashes: string[] }[]> | null =
    null
  const build = () =>
    (built ??= Promise.all(
      packs.flatMap((pack) =>
        Object.entries(pack.files).map(async ([name, from]) => {
          const raw = readFileSync(join(pack.pkg, from))
          const source = await gzip(raw, { level: 9 })
          const path = `${pack.dir}/${pack.version}/${name}`
          return { path, name, source, hashes: [sha256(source), sha256(raw)] }
        }),
      ),
    ))
  let serving = false
  return {
    name: 'boxy-packed-assets',
    configResolved(config) {
      serving = config.command === 'serve'
    },
    resolveId(id) {
      if (id === HASHES_ID) return `\0${HASHES_ID}`
    },
    async load(id) {
      if (id !== `\0${HASHES_ID}`) return
      // Development and tests serve the files straight from node_modules
      if (serving) return 'export const PACKED_SHA256 = {}'
      const files = await build()
      const hashes = Object.fromEntries(files.map((f) => [f.path, f.hashes]))
      return `export const PACKED_SHA256 = ${JSON.stringify(hashes)}`
    },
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
        if (!Object.hasOwn(pack.files, name)) return next()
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
      const files = await build()
      for (const f of files)
        this.emitFile({ type: 'asset', fileName: `${f.path}.gz`, source: f.source })
      for (const pack of packs) {
        const folder = `${pack.dir}/${pack.version}`
        const listed = files
          .filter((f) => f.path.startsWith(`${folder}/`))
          .map((f) => ({ name: f.name, size: f.source.length }))
        this.emitFile({
          type: 'asset',
          fileName: `${folder}/files.json`,
          source: JSON.stringify({ version: pack.version, files: listed }),
        })
      }
      // The service worker, with the hashes and the security policy filled in
      const hashes = Object.fromEntries(files.map((f) => [f.path, f.hashes]))
      const sw = readFileSync(join(import.meta.dirname, 'src/sw.js'), 'utf8')
      const filled = sw
        .replace("/* CSP */ ''", JSON.stringify(`${CSP}; frame-ancestors 'none'`))
        .replace('/* PACKED_SHA256 */ {}', JSON.stringify(hashes))
      if (filled === sw || filled.includes('/* CSP */') || filled.includes('/* PACKED_SHA256 */'))
        this.error('src/sw.js: placeholders not found')
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: filled })
    },
  }
}

/** The inline script in index.html (sets the theme before first paint), which the policy allows by hash */
const THEME_SCRIPT = /<script>([\s\S]*?)<\/script>/.exec(
  readFileSync(join(import.meta.dirname, 'index.html'), 'utf8'),
)![1]

/**
 * Content-Security-Policy. Everything runs from this site; the only other
 * site is jsDelivr, for free fonts in DOCX to PDF (fetched as data). Images
 * may come from any https: site, because Markdown files point to web images
 * (badges, screenshots); the Markdown viewer asks before loading them. WebAssembly
 * needs 'wasm-unsafe-eval'; ffmpeg and LibreOffice start their threads from blob: URLs.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' blob: 'sha256-${createHash('sha256').update(THEME_SCRIPT).digest('base64')}'`,
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data: https://cdn.jsdelivr.net",
  "img-src 'self' blob: data: https:",
  "media-src 'self' blob:",
  "font-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

/** Put the policy in index.html too, for the first visit before the service worker runs */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'boxy-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes(`<script>${THEME_SCRIPT}</script>`))
          throw new Error('index.html: the theme script changed after the policy hashed it')
        return [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
            injectTo: 'head-prepend',
          },
        ]
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Must match the repo name, or the site loads blank on GitHub Pages
  base: BASE,
  plugins: [react(), tailwindcss(), pdfjsAssets(), packedAssets(PACKED), contentSecurityPolicy()],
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
