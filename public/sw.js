/*
 * Boxy's service worker.
 *
 * 1. Makes every page "cross-origin isolated" by adding two headers that
 *    GitHub Pages can't send. Browsers only allow SharedArrayBuffer, which
 *    LibreOffice (DOCX to PDF) and ffmpeg need for their threads, on isolated pages.
 * 2. Serves the big WebAssembly programs (LibreOffice from office/<version>/,
 *    ffmpeg from ffmpeg/ and ffmpeg-mt/): they're stored gzipped (in a cache
 *    named after the folder once downloaded) and unpacked here.
 *
 * Every response from this site gets the headers; requests to other sites
 * pass through untouched.
 */
const ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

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
    event.respondWith(packedFile(url, PACKED[folder]))
    return
  }
  event.respondWith(fetch(request).then(isolate, () => fetch(request)))
})

function isolate(response) {
  // Opaque and error responses can't be changed
  if (response.status === 0 || response.type === 'opaqueredirect') return response
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(ISOLATION)) headers.set(k, v)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const TYPES = { wasm: 'application/wasm', js: 'text/javascript', data: 'application/octet-stream' }

async function packedFile(url, cacheName) {
  const gzUrl = `${url.origin}${url.pathname}.gz`
  const cache = await caches.open(cacheName)
  let response = await cache.match(gzUrl)
  if (!response) response = await fetch(gzUrl)
  if (!response.ok || !response.body) return isolate(response)
  const ext = url.pathname.split('.').pop()
  const headers = { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', ...ISOLATION }
  return new Response(await gunzipIfNeeded(response.body), { headers })
}

/** Unpack a gzip stream, unless the browser already did (if the host sent it with Content-Encoding) */
async function gunzipIfNeeded(body) {
  const reader = body.getReader()
  const first = await reader.read()
  const stream = new ReadableStream({
    start(controller) {
      if (first.done) controller.close()
      else controller.enqueue(first.value)
    },
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
  const zipped = !first.done && first.value[0] === 0x1f && first.value[1] === 0x8b
  return zipped ? stream.pipeThrough(new DecompressionStream('gzip')) : stream
}
