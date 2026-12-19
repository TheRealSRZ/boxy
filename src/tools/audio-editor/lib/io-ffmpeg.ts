/**
 * Running ffmpeg.wasm for the audio editor: downloading it when needed, a
 * fresh engine per job, progress from its log, a watchdog for when it stops
 * responding, and failures turned into sentences for people.
 */
import { FFFSType, type FFmpeg } from '@ffmpeg/ffmpeg'
import { canUseThreads, engineFiles, startEngine, stopEngine } from '../../../lib/ffmpegEngine'
import { AudioEditError } from './clip'

/** Cancel was pressed */
export class CancelledError extends Error {}

/** Progress of a job that may have to download ffmpeg first */
export interface FfmpegProgress {
  step: 'download' | 'encode'
  /** 0..1, or null when unknown */
  fraction: number | null
}

/** No sign of life from ffmpeg for this long means it's stuck */
const STUCK_MS = 90_000

/** Where WORKERFS puts the files given to a job */
export const IN_DIR = '/in'

/** Bytes of ffmpeg still to download (0 when cached) */
export function bytesToDownload(): Promise<number> {
  return engineFiles().bytesToDownload()
}

/**
 * Download ffmpeg into the browser's cache if it isn't there yet, reporting
 * step 'download'. Does nothing (and reports nothing) once it's cached.
 */
export async function ensureEngine(
  onProgress: (p: FfmpegProgress) => void,
  signal: AbortSignal,
): Promise<void> {
  const files = engineFiles()
  const left = await files.bytesToDownload().catch(() => 1)
  if (left <= 0) return
  if (signal.aborted) throw new CancelledError()
  try {
    const total = await files.downloadSize()
    onProgress({ step: 'download', fraction: total > 0 ? (total - left) / total : null })
    await files.download(
      (loaded, t) => onProgress({ step: 'download', fraction: t > 0 ? loaded / t : null }),
      signal,
    )
  } catch (e) {
    if (signal.aborted) throw new CancelledError()
    console.warn('ffmpeg download failed', e)
    throw new AudioEditError(
      "The sound converter couldn't be downloaded. Check your internet connection, then try again.",
    )
  }
}

/** Why ffmpeg failed, from the end of its log, as a sentence for people */
export function explain(log: string[], reading = false): string {
  const text = log.slice(-40).join('\n')
  if (/out of memory|Cannot allocate memory|memory access out of bounds|Aborted\(/i.test(text))
    return 'Your browser ran out of memory. Try a shorter part, or close other tabs and try again.'
  if (
    /Invalid data found|could not find codec parameters|moov atom not found|EBML header parsing failed/i.test(
      text,
    )
  )
    return "This file couldn't be read. Check that it plays in a media player; it may be damaged or cut short."
  if (/Decoder .* not found|Unknown decoder|no decoder|unsupported codec/i.test(text))
    return "This file's sound is in a format the editor can't open. Convert it to MP3 or WAV with another app first."
  if (/does not contain any stream|Stream map .* matches no streams|no audio/i.test(text))
    return 'This file has no sound in it. Pick an audio file, or a video with sound.'
  return reading
    ? "This file couldn't be opened. Check that it plays in a media player, or convert it to MP3 or WAV first."
    : "The sound couldn't be processed. Try again, or try other settings."
}

/** Progress lines look like "size=  120kB time=00:00:04.00 bitrate=…" */
export function logTime(line: string): number | null {
  const m = /time=\s*(-?)(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line)
  if (!m || m[1]) return null
  return Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4])
}

export interface FfmpegJob<P = undefined> {
  /** Files read in place (WORKERFS, not copied into ffmpeg's memory), under /in/ */
  mount: File[]
  /** Small files copied into ffmpeg's memory, at these paths */
  write?: { path: string; data: Uint8Array }[]
  /** Runs first, e.g. ffprobe; its result is passed to `args` */
  probe?: (ffmpeg: FFmpeg) => Promise<P>
  /** The ffmpeg arguments after -hide_banner -loglevel info, ending with `output` */
  args: (probed: P) => string[] | Promise<string[]>
  output: string
  /** Seconds of output expected, for progress (0 = unknown) */
  duration: number | ((probed: P) => number)
  /** Turning ffmpeg's log into a sentence when it fails */
  reading?: boolean
  /** More files to read back after the output (e.g. a cover picture); missing ones are skipped */
  extra?: string[]
}

export interface FfmpegResult<P = undefined> {
  data: Uint8Array
  extra: Record<string, Uint8Array>
  probed: P
}

/**
 * Run one ffmpeg job: download ffmpeg if needed, start a fresh engine, run,
 * read the output back, and stop the engine. When the multithreaded build
 * crashes, it gets one more go on the single-threaded one. Throws
 * AudioEditError with a sentence for people, or CancelledError.
 */
export async function runFfmpeg<P = undefined>(
  job: FfmpegJob<P>,
  onProgress: (p: FfmpegProgress) => void,
  signal: AbortSignal,
): Promise<FfmpegResult<P>> {
  await ensureEngine(onProgress, signal)
  if (signal.aborted) throw new CancelledError()
  onProgress({ step: 'encode', fraction: 0 })
  const threads = canUseThreads()
  try {
    return await attempt(job, onProgress, signal, threads)
  } catch (e) {
    if (signal.aborted) throw new CancelledError()
    // The multithreaded build is faster but less tested: crashes get one go on the other
    if (threads && !(e instanceof AudioEditError)) {
      console.warn('Multithreaded ffmpeg failed; trying single-threaded', e)
      onProgress({ step: 'encode', fraction: 0 })
      return attempt(job, onProgress, signal, false)
    }
    throw e
  }
}

async function attempt<P>(
  job: FfmpegJob<P>,
  onProgress: (p: FfmpegProgress) => void,
  signal: AbortSignal,
  threads: boolean,
): Promise<FfmpegResult<P>> {
  const onAbort = () => stopEngine()
  signal.addEventListener('abort', onAbort)
  let started = false
  try {
    const { ffmpeg } = await startEngine(threads)
    started = true
    if (signal.aborted) throw new CancelledError()
    if (job.mount.length) {
      await ffmpeg.createDir(IN_DIR)
      await ffmpeg.mount(FFFSType.WORKERFS, { files: job.mount }, IN_DIR)
    }
    // writeFile hands the bytes' buffer to the worker, so give it a copy, not the caller's
    for (const w of job.write ?? []) await ffmpeg.writeFile(w.path, w.data.slice())
    const probed = (job.probe ? await job.probe(ffmpeg) : undefined) as P
    if (signal.aborted) throw new CancelledError()
    const args = await job.args(probed)
    const duration = typeof job.duration === 'function' ? job.duration(probed) : job.duration

    const log: string[] = []
    let last = Date.now()
    ffmpeg.on('log', ({ message }) => {
      last = Date.now()
      log.push(message)
      if (log.length > 200) log.splice(0, 100)
      const t = logTime(message)
      if (t !== null && duration > 0)
        onProgress({ step: 'encode', fraction: Math.min(0.99, t / duration) })
    })
    // ffprobe's -v error stays set in this ffmpeg, so set the level back to see progress
    const exec = ffmpeg.exec(['-hide_banner', '-loglevel', 'info', ...args])
    const stuck = new Promise<never>((_, reject) => {
      const timer = setInterval(() => {
        if (Date.now() - last > STUCK_MS) {
          clearInterval(timer)
          reject(new Error('ffmpeg stopped responding'))
        }
      }, 5000)
      signal.addEventListener('abort', () => clearInterval(timer))
      void exec.finally(() => clearInterval(timer)).catch(() => {})
    })
    let code: number
    try {
      code = await Promise.race([exec, stuck])
    } catch (e) {
      if (signal.aborted) throw new CancelledError()
      // Out of memory shows up as a crash of the worker; say so when the log does
      const why = explain(log, job.reading)
      if (/memory/.test(why)) throw new AudioEditError(why)
      throw e
    }
    if (signal.aborted) throw new CancelledError()
    if (code !== 0) {
      console.warn('ffmpeg failed:\n' + log.slice(-20).join('\n'))
      throw new AudioEditError(explain(log, job.reading))
    }
    const data = (await ffmpeg.readFile(job.output)) as Uint8Array
    const extra: Record<string, Uint8Array> = {}
    for (const path of job.extra ?? []) {
      try {
        extra[path] = (await ffmpeg.readFile(path)) as Uint8Array
      } catch {
        // Not made: fine
      }
    }
    onProgress({ step: 'encode', fraction: 1 })
    return { data, extra, probed }
  } finally {
    signal.removeEventListener('abort', onAbort)
    // A fresh engine for every job: frees the memory straight away
    if (started) stopEngine()
  }
}

/** Raw f32le bytes from ffmpeg as floats (copied only when they aren't aligned) */
export function asFloats(data: Uint8Array): Float32Array {
  const usable = data.byteLength - (data.byteLength % 4)
  if (data.byteOffset % 4 === 0) return new Float32Array(data.buffer, data.byteOffset, usable / 4)
  return new Float32Array(data.slice(0, usable).buffer)
}

/** A File holding raw samples, for mounting with WORKERFS */
export function rawFile(samples: Float32Array, name = 'in.raw'): File {
  return new File([samples as Float32Array<ArrayBuffer>], name)
}
