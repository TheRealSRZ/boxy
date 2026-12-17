/**
 * LibreOffice compiled to WebAssembly, which turns Word documents into PDFs
 * exactly as the desktop LibreOffice does. Its files are downloaded once
 * (about 80 MB) into the browser's cache, then the service worker serves them.
 */
import type { FontData, WorkerBrowserConverter } from '@matbee/libreoffice-converter/browser'

const BASE = `${import.meta.env.BASE_URL}office/${__OFFICE_VERSION__}/`
const CACHE = 'boxy-office'

interface Manifest {
  version: string
  files: { name: string; size: number }[]
}

let manifestPromise: Promise<Manifest> | null = null
function manifest(): Promise<Manifest> {
  manifestPromise ??= fetch(`${BASE}files.json`).then((r) => {
    if (!r.ok) throw new Error('files.json')
    return r.json() as Promise<Manifest>
  })
  manifestPromise.catch(() => (manifestPromise = null))
  return manifestPromise
}

/** Download size in bytes, for telling people before they start */
export async function downloadSize(): Promise<number> {
  const m = await manifest()
  return m.files.reduce((s, f) => s + f.size, 0)
}

/** Bytes still to download; 0 once everything is cached */
export async function bytesToDownload(): Promise<number> {
  if (!('caches' in window)) return downloadSize()
  const [m, cache] = await Promise.all([manifest(), caches.open(CACHE)])
  let left = 0
  for (const f of m.files) if (!(await cache.match(`${BASE}${f.name}.gz`))) left += f.size
  return left
}

/**
 * Download LibreOffice's files into the cache, with progress in bytes. Files
 * from older versions are deleted first.
 */
export async function downloadOffice(
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const m = await manifest()
  const total = m.files.reduce((s, f) => s + f.size, 0)
  const cache = await caches.open(CACHE)
  const current = new Set(m.files.map((f) => new URL(`${BASE}${f.name}.gz`, location.href).href))
  for (const req of await cache.keys()) if (!current.has(req.url)) await cache.delete(req)
  let loaded = 0
  for (const f of m.files) {
    const url = `${BASE}${f.name}.gz`
    if (await cache.match(url)) {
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
    await cache.put(
      url,
      new Response(res.body.pipeThrough(counter), {
        headers: { 'Content-Type': 'application/gzip' },
      }),
    )
    loaded += f.size
    onProgress(loaded, total)
  }
}

let engine: { converter: WorkerBrowserConverter; fonts: string } | null = null
/** Starts happen one after another, so two can't run at once */
let queue: Promise<unknown> = Promise.resolve()

/** Stop LibreOffice and free its memory (several hundred MB) */
export function stopOffice(): void {
  // The library's own destroy() crashes the worker, so end the worker directly
  const worker = (engine?.converter as unknown as { worker?: Worker } | undefined)?.worker
  worker?.terminate()
  engine = null
}

/**
 * A running LibreOffice with these extra fonts. Fonts can only be added at
 * start-up, so a different set means starting again (a few seconds).
 */
export function startOffice(fonts: FontData[]): Promise<WorkerBrowserConverter> {
  const key = fonts
    .map((f) => `${f.filename}:${f.data.byteLength}`)
    .sort()
    .join('|')
  const run = queue.then(async () => {
    if (engine?.fonts === key) return engine.converter
    stopOffice()
    const { WorkerBrowserConverter } = await import('@matbee/libreoffice-converter/browser')
    const converter = new WorkerBrowserConverter({
      sofficeJs: `${BASE}soffice.js`,
      sofficeWasm: `${BASE}soffice.wasm`,
      sofficeData: `${BASE}soffice.data`,
      // Newer Emscripten builds start their threads from the main script
      sofficeWorkerJs: `${BASE}soffice.js`,
      browserWorkerJs: `${BASE}browser.worker.js`,
      fonts,
    })
    try {
      await converter.initialize()
    } catch (e) {
      ;(converter as unknown as { worker?: Worker }).worker?.terminate()
      throw e
    }
    engine = { converter, fonts: key }
    return converter
  })
  queue = run.catch(() => {})
  return run
}

export class PasswordNeededError extends Error {}

/** LibreOffice stopped answering and was shut down; start it again to retry */
export class ConverterStuckError extends Error {}

/** Longest a document may take: a minute, plus 30 seconds for each MB */
function timeLimit(bytes: Uint8Array): number {
  return Math.min(300_000, 60_000 + (bytes.byteLength / 1_000_000) * 30_000)
}

/** Convert one document. `filter` is LibreOffice's PDF export settings as JSON. */
export async function convertToPdf(
  converter: WorkerBrowserConverter,
  bytes: Uint8Array,
  fileName: string,
  filter: string,
  password?: string,
): Promise<Uint8Array> {
  let timer: ReturnType<typeof setTimeout> | undefined
  // Very rarely the WebAssembly threads stop answering; don't wait forever
  const stuck = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stopOffice()
      reject(new ConverterStuckError('LibreOffice stopped answering.'))
    }, timeLimit(bytes))
  })
  try {
    const result = await Promise.race([
      converter.convert(
        bytes,
        {
          outputFormat: 'pdf',
          filterOptions: filter || undefined,
          password: password || undefined,
        },
        fileName,
      ),
      stuck,
    ])
    if (!result.data?.length) throw new Error('LibreOffice made an empty file.')
    return result.data
  } catch (e) {
    if (e instanceof ConverterStuckError) throw e
    const code = (e as { code?: string })?.code
    const msg = e instanceof Error ? e.message : String(e)
    if (code === 'PASSWORD_REQUIRED' || /password/i.test(msg)) throw new PasswordNeededError(msg)
    throw e
  } finally {
    clearTimeout(timer)
  }
}
