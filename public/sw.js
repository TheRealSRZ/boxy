/*
 * Boxy's service worker.
 *
 * 1. Makes every page "cross-origin isolated" by adding two headers that
 *    GitHub Pages can't send. Browsers only allow SharedArrayBuffer, which
 *    LibreOffice (DOCX to PDF) needs for its threads, on isolated pages.
 * 2. Serves LibreOffice's files from office/<version>/: they're stored gzipped
 *    (in the "boxy-office" cache once downloaded) and unpacked here.
 *
 * Every response from this site gets the headers; requests to other sites
 * pass through untouched.
 */
const ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

const OFFICE_CACHE = 'boxy-office'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
  const scope = new URL(self.registration.scope).pathname
  if (
    request.method === 'GET' &&
    url.pathname.startsWith(`${scope}office/`) &&
    !url.pathname.endsWith('.gz') &&
    !url.pathname.endsWith('.json')
  ) {
    event.respondWith(officeFile(url))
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

async function officeFile(url) {
  const gzUrl = `${url.origin}${url.pathname}.gz`
  const cache = await caches.open(OFFICE_CACHE)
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
