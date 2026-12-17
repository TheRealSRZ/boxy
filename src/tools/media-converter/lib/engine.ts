/**
 * ffmpeg compiled to WebAssembly (ffmpeg.wasm). Its files (about 10 MB) are
 * downloaded once into the browser's cache. On cross-origin isolated pages
 * (see src/lib/isolation.ts) the multithreaded build is used, which encodes
 * H.264 about 2.5 times faster on a 4-core computer.
 */
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { packedFiles, readPacked, type PackedFiles } from '../../../lib/packedFiles'

const ROOT = import.meta.env.BASE_URL
const single = packedFiles(`${ROOT}ffmpeg/${__FFMPEG_VERSION__}/`, 'boxy-ffmpeg')
const multi = packedFiles(`${ROOT}ffmpeg-mt/${__FFMPEG_MT_VERSION__}/`, 'boxy-ffmpeg-mt')
const CACHE = new Map([
  [single, 'boxy-ffmpeg'],
  [multi, 'boxy-ffmpeg-mt'],
])

/** Threads need SharedArrayBuffer, which only isolated pages have */
export function canUseThreads(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && window.crossOriginIsolated
}

/** The build this browser uses */
export function engineFiles(threads = canUseThreads()): PackedFiles {
  return threads ? multi : single
}

/** Unpacked blob: URLs, made once per file and kept for the whole visit */
const blobUrls = new Map<string, Promise<string>>()

/**
 * URL of one of the engine's files. The service worker unpacks the cached
 * .gz files; without it (private windows, some browsers) they're checked and
 * unpacked here into blob: URLs.
 */
function fileUrl(files: PackedFiles, name: string, type: string): Promise<string> {
  const url = `${files.base}${name}`
  if (import.meta.env.DEV || navigator.serviceWorker?.controller) return Promise.resolve(url)
  let made = blobUrls.get(url)
  if (!made) {
    made = unpack(`${url}.gz`, CACHE.get(files)!, type)
    blobUrls.set(url, made)
    made.catch(() => blobUrls.delete(url))
  }
  return made
}

async function unpack(gzUrl: string, cache: string, type: string): Promise<string> {
  let bytes = new Blob([await readPacked(gzUrl, cache)])
  // Unpack, unless the browser already did (when the host sent it with Content-Encoding)
  const head = new Uint8Array(await bytes.slice(0, 2).arrayBuffer())
  if (head[0] === 0x1f && head[1] === 0x8b)
    bytes = await new Response(bytes.stream().pipeThrough(new DecompressionStream('gzip'))).blob()
  return URL.createObjectURL(new Blob([bytes], { type }))
}

export interface Engine {
  ffmpeg: FFmpeg
  threaded: boolean
}

let running: Engine | null = null

/**
 * Start a fresh ffmpeg (about half a second once downloaded). Each file gets
 * its own, because ffmpeg.wasm's memory gets corrupted after many runs.
 */
export async function startEngine(threads = canUseThreads()): Promise<Engine> {
  stopEngine()
  const files = engineFiles(threads)
  const [coreURL, wasmURL, workerURL] = await Promise.all([
    fileUrl(files, 'ffmpeg-core.js', 'text/javascript'),
    fileUrl(files, 'ffmpeg-core.wasm', 'application/wasm'),
    threads ? fileUrl(files, 'ffmpeg-core.worker.js', 'text/javascript') : undefined,
  ])
  const ffmpeg = new FFmpeg()
  const engine = { ffmpeg, threaded: threads }
  running = engine
  try {
    await ffmpeg.load({ coreURL, wasmURL, workerURL })
  } catch (e) {
    // Don't leave a half-started worker holding its memory
    if (running === engine) stopEngine()
    else ffmpeg.terminate()
    throw e
  }
  return engine
}

/** Stop ffmpeg at once and free its memory: for Cancel and after each file */
export function stopEngine(): void {
  running?.ffmpeg.terminate()
  running = null
}
