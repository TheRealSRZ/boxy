/*
 * Boxy's service worker. vite.config.ts builds it into dist/sw.js, filling in
 * the two values marked with comments below.
 *
 * 1. Makes every page "cross-origin isolated" by adding two headers that
 *    GitHub Pages can't send. Browsers only allow SharedArrayBuffer, which
 *    LibreOffice (DOCX to PDF) and ffmpeg need for their threads, on isolated pages.
 * 2. Adds the Content-Security-Policy as a header too, so it also covers
 *    workers and can say who may frame the site (index.html has it as a meta tag
 *    for the very first visit).
 * 3. Serves the big WebAssembly programs (LibreOffice from office/<version>/,
 *    ffmpeg from ffmpeg/ and ffmpeg-mt/): they're stored gzipped (in a cache
 *    named after the folder once downloaded) and unpacked here. Every file is
 *    checked against the SHA-256 recorded at build time before it runs, because
 *    Cache Storage is shared with every other site on this origin
 *    (<user>.github.io/<other repo>/) and anything there could write to it.
 *
 * Every response from this site gets the headers; requests to other sites
 * pass through untouched.
 */
const CSP = /* CSP */ ''

/**
 * Path under the scope (like ffmpeg/0.12.10/ffmpeg-core.wasm) → SHA-256 hex of
 * the .gz file and of the unpacked file (some hosts unpack it on the way)
 */
const PACKED_SHA256 = /* PACKED_SHA256 */ {}

const HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  ...(CSP ? { 'Content-Security-Policy': CSP } : {}),
}

/**
 * LibreOffice's worker builds some JavaScript at run time (Emscripten's embind),
 * so only its own files get 'unsafe-eval'. A worker's policy comes from its own
 * script's headers, so pages keep the strict one.
 */
const OFFICE_HEADERS = CSP
  ? {
      ...HEADERS,
      'Content-Security-Policy': CSP.replace(
        "'wasm-unsafe-eval'",
        "'wasm-unsafe-eval' 'unsafe-eval'",
      ),
    }
  : HEADERS

/** Folder → cache name. src/lib/packedFiles.ts downloads into the same caches. */
const PACKED = {
  'office/': 'boxy-office',
  'ffmpeg/': 'boxy-ffmpeg',
  'ffmpeg-mt/': 'boxy-ffmpeg-mt',
}

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
  const scope = new URL(self.registration.scope).pathname
  const folder = Object.keys(PACKED).find((dir) => url.pathname.startsWith(`${scope}${dir}`))
  if (
    folder &&
    request.method === 'GET' &&
    !url.pathname.endsWith('.gz') &&
    !url.pathname.endsWith('.json')
  ) {
    event.respondWith(packedFile(url, url.pathname.slice(scope.length), PACKED[folder]))
    return
  }
  event.respondWith(fetch(request).then(isolate, () => fetch(request)))
})

function isolate(response) {
  // Opaque and error responses can't be changed
  if (response.status === 0 || response.type === 'opaqueredirect') return response
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(HEADERS)) headers.set(k, v)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const TYPES = { wasm: 'application/wasm', js: 'text/javascript', data: 'application/octet-stream' }

async function packedFile(url, path, cacheName) {
  const expected = PACKED_SHA256[path]
  if (!expected) return new Response('Unknown file', { status: 404, headers: HEADERS })
  const gzUrl = `${url.origin}${url.pathname}.gz`
  const cache = await caches.open(cacheName)
  let bytes = await verified(await cache.match(gzUrl), expected)
  if (!bytes) {
    // Not downloaded yet, or the cached copy was changed: throw it away and use the network
    await cache.delete(gzUrl)
    const response = await fetch(gzUrl, { cache: 'no-store' })
    if (!response.ok) return isolate(response)
    bytes = await verified(response, expected)
    if (!bytes)
      return new Response('File failed its integrity check', { status: 502, headers: HEADERS })
  }
  const ext = url.pathname.split('.').pop()
  const base = cacheName === 'boxy-office' ? OFFICE_HEADERS : HEADERS
  return new Response(gunzipIfNeeded(bytes), {
    headers: { ...base, 'Content-Type': TYPES[ext] ?? 'application/octet-stream' },
  })
}

/** The response's bytes if their SHA-256 is one of the expected ones, else null */
async function verified(response, expected) {
  if (!response?.ok) return null
  const bytes = await response.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
  return expected.includes(hex) ? bytes : null
}

/** Unpack gzip bytes, unless the browser already did (if the host sent them with Content-Encoding) */
function gunzipIfNeeded(bytes) {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
  const stream = new Blob([bytes]).stream()
  const zipped = head[0] === 0x1f && head[1] === 0x8b
  return zipped ? stream.pipeThrough(new DecompressionStream('gzip')) : stream
}
