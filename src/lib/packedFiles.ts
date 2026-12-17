/**
 * Big WebAssembly programs (LibreOffice, ffmpeg) ship gzipped in a folder like
 * office/<version>/, with a files.json listing their sizes. They're downloaded
 * once into a Cache Storage cache, then public/sw.js serves them unpacked.
 */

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

/** `cache` must match the cache name public/sw.js uses for this folder */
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
      let got = 0
      const counter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          got += chunk.byteLength
          onProgress(loaded + Math.min(got, f.size), total)
          controller.enqueue(chunk)
        },
      })
      await store.put(
        url,
        new Response(res.body.pipeThrough(counter), {
          headers: { 'Content-Type': 'application/gzip' },
        }),
      )
      loaded += f.size
      onProgress(loaded, total)
    }
  }

  return { base, downloadSize, bytesToDownload, download }
}
