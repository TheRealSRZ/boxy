/**
 * LibreOffice compiled to WebAssembly, which turns Word documents into PDFs
 * exactly as the desktop LibreOffice does. Its files are downloaded once
 * (about 80 MB) into the browser's cache, then the service worker serves them.
 */
import type { FontData, WorkerBrowserConverter } from '@matbee/libreoffice-converter/browser'
import { packedFiles } from '../../../lib/packedFiles'

const files = packedFiles(`${import.meta.env.BASE_URL}office/${__OFFICE_VERSION__}/`, 'boxy-office')
const BASE = files.base

/** Download size in bytes, for telling people before they start */
export const downloadSize = files.downloadSize
/** Bytes still to download; 0 once everything is cached */
export const bytesToDownload = files.bytesToDownload
/** Download LibreOffice's files into the cache, with progress in bytes */
export const downloadOffice = files.download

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
