/**
 * Big WebAssembly programs (LibreOffice, ffmpeg) ship gzipped in a folder like
 * office/<version>/, with a files.json listing their sizes. They're downloaded
 * once into a Cache Storage cache, then src/sw.js serves them unpacked.
 *
 * Every file is checked against the SHA-256 built into the app before it's
 * stored or used: Cache Storage is shared with every other site on this
 * origin (<user>.github.io/<other repo>/), so a cached copy can't be trusted.
 */
import { PACKED_SHA256 } from 'virtual:boxy-packed'

interface Manifest {
  version: string
  files: { name: string; size: number }[]
}

export interface PackedFiles {
  /** Folder URL, ending in / */
  base: string
  /** Download size in bytes, for telling people before they start */
  downloadSize: () => Promise<number>
  /** Bytes still to download; 0 once everything is cached */
  bytesToDownload: () => Promise<number>
  /** Download into the cache, with progress in bytes. Files from older versions are deleted first. */
  download: (
    onProgress: (loaded: number, total: number) => void,
    signal?: AbortSignal,
  ) => Promise<void>
}

const ROOT = import.meta.env.BASE_URL

/** SHA-256 of the bytes, as hex */
export async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Whether these bytes are the file at this URL (a .gz under the site) as built.
 * `hashes` is for tests; development builds have none and allow everything.
 */
export async function isGenuine(
  url: string,
  bytes: BufferSource,
  hashes: Record<string, string[]> = PACKED_SHA256,
  dev = import.meta.env.DEV,
): Promise<boolean> {
  if (dev) return true
  const path = new URL(url, globalThis.location?.href ?? 'http://localhost/').pathname.replace(
    /\.gz$/,
    '',
  )
  const expected = path.startsWith(ROOT) ? hashes[path.slice(ROOT.length)] : undefined
  return !!expected && expected.includes(await sha256Hex(bytes))
}

/** Read a packed .gz from the cache if the copy there is genuine, else from the network */
export async function readPacked(url: string, cache: string): Promise<ArrayBuffer> {
  if ('caches' in window) {
    const store = await caches.open(cache)
    const cached = await store.match(url)
    if (cached) {
      const bytes = await cached.arrayBuffer()
      if (await isGenuine(url, bytes)) return bytes
      await store.delete(url)
    }
  }
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Couldn't load ${url} (${res.status})`)
  const bytes = await res.arrayBuffer()
  if (!(await isGenuine(url, bytes))) throw new Error(`${url} failed its integrity check`)
  return bytes
}

/** `cache` must match the cache name src/sw.js uses for this folder */
export function packedFiles(base: string, cache: string): PackedFiles {
  let manifestPromise: Promise<Manifest> | null = null
  function manifest(): Promise<Manifest> {
    manifestPromise ??= fetch(`${base}files.json`).then((r) => {
      if (!r.ok) throw new Error('files.json')
      return r.json() as Promise<Manifest>
    })
    manifestPromise.catch(() => (manifestPromise = null))
    return manifestPromise
  }

  async function downloadSize(): Promise<number> {
    const m = await manifest()
    return m.files.reduce((s, f) => s + f.size, 0)
  }

  async function bytesToDownload(): Promise<number> {
    if (!('caches' in window)) return downloadSize()
    const [m, store] = await Promise.all([manifest(), caches.open(cache)])
    let left = 0
    for (const f of m.files) if (!(await store.match(`${base}${f.name}.gz`))) left += f.size
    return left
  }

  async function download(
    onProgress: (loaded: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const m = await manifest()
    const total = m.files.reduce((s, f) => s + f.size, 0)
    const store = await caches.open(cache)
    const current = new Set(m.files.map((f) => new URL(`${base}${f.name}.gz`, location.href).href))
    for (const req of await store.keys()) if (!current.has(req.url)) await store.delete(req)
    let loaded = 0
    for (const f of m.files) {
      const url = `${base}${f.name}.gz`
      if (await store.match(url)) {
        loaded += f.size
        onProgress(loaded, total)
        continue
      }
      const res = await fetch(url, { signal, cache: 'no-store' })
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let got = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        got += value.byteLength
        onProgress(loaded + Math.min(got, f.size), total)
      }
      const bytes = await new Blob(chunks as BlobPart[]).arrayBuffer()
      if (!(await isGenuine(url, bytes)))
        throw new Error(`Download failed: ${f.name} isn't the expected file`)
      await store.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/gzip' } }))
      loaded += f.size
      onProgress(loaded, total)
    }
  }

  return { base, downloadSize, bytesToDownload, download }
}
