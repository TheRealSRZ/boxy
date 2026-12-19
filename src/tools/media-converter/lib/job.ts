/** Converting one file: start ffmpeg, read the file's details, run, collect the result */
import { FFFSType } from '@ffmpeg/ffmpeg'
import { canUseThreads, startEngine, stopEngine, type Engine } from '../../../lib/ffmpegEngine'
import { hasWebCodecs } from './fastSupport'
import { PlanError, type FastPlan, type Plan, type PlanContext } from './plan'
import { logTime, parseProbe, type MediaInfo } from './probe'

export interface JobResult {
  blob: Blob
  ext: string
  /** The video was copied without re-encoding */
  copied: boolean
  info: MediaInfo
  /** Which converter made it */
  engine: 'webcodecs' | 'ffmpeg'
}

export interface Job {
  /** Turns the file's details into ffmpeg arguments; may throw PlanError */
  plan: (info: MediaInfo, ctx: PlanContext) => Plan
  /** The same job for the browser's own encoders, or null when only ffmpeg can do it */
  fast?: (info: MediaInfo) => FastPlan | null
  /** Called once before ffmpeg is first needed, to download it */
  prepare: () => Promise<void>
}

/** ffmpeg stopped with an error; `reason` is a sentence for people */
export class JobError extends Error {}

/** Cancel was pressed */
export class CancelledError extends Error {}

/** No sign of life from ffmpeg for this long means it's stuck */
const STUCK_MS = 90_000

const IN_DIR = '/in'

/** Keep the extension (ffmpeg guesses some formats from it); drop anything odd */
function safeName(name: string): string {
  const ext = /\.[a-z0-9]{1,5}$/i.exec(name)?.[0] ?? ''
  return `input${ext.toLowerCase()}`
}

/** Why ffmpeg failed, from the end of its log */
export function explain(log: string[]): string {
  const text = log.slice(-40).join('\n')
  if (
    /Invalid data found|could not find codec parameters|moov atom not found|EBML header parsing failed/i.test(
      text,
    )
  )
    return "This file couldn't be read. Check that it plays in a media player; it may be damaged or cut short."
  if (/does not contain any stream|Stream map .* matches no streams/i.test(text))
    return "This file doesn't have the right kind of track (video or sound) for this. Try another mode above."
  if (/out of memory|Cannot allocate memory|memory access out of bounds/i.test(text))
    return 'Your browser ran out of memory. Try a shorter part (Start and End), a smaller size, or close other tabs.'
  if (/Decoder .* not found|Unknown decoder|no decoder|unsupported codec/i.test(text))
    return "This file uses a format the converter can't open. Try a different copy of it, or convert it with another app first."
  return "The converter couldn't finish this file. Try other settings, or a different format."
}

/**
 * Convert `file`, the fast way (the browser's own encoders) when the job and
 * the browser allow it, else with ffmpeg. Progress goes from 0 to 1.
 */
export async function convert(
  file: File,
  job: Job,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<JobResult> {
  if (job.fast) {
    const result = await attemptFast(file, job.fast, onProgress, signal)
    if (result) return result
  }
  await job.prepare()
  if (signal.aborted) throw new CancelledError()
  const plan = job.plan
  const threads = canUseThreads()
  try {
    return await attempt(file, plan, onProgress, signal, threads)
  } catch (e) {
    if (signal.aborted) throw new CancelledError()
    // The multithreaded build is faster but less tested: crashes get one go on the other
    if (threads && !(e instanceof JobError) && !(e instanceof PlanError)) {
      console.warn('Multithreaded ffmpeg failed; trying single-threaded', e)
      onProgress(0)
      return attempt(file, plan, onProgress, signal, false)
    }
    throw e
  }
}

async function attempt(
  file: File,
  makePlan: (info: MediaInfo, ctx: PlanContext) => Plan,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  threads: boolean,
): Promise<JobResult> {
  const onAbort = () => stopEngine()
  signal.addEventListener('abort', onAbort)
  let engine: Engine | null = null
  try {
    engine = await startEngine(threads)
    if (signal.aborted) throw new CancelledError()
    const { ffmpeg } = engine
    const name = safeName(file.name)
    const input = `${IN_DIR}/${name}`
    await ffmpeg.createDir(IN_DIR)
    // WORKERFS reads the file in place, so big files aren't copied into memory
    await ffmpeg.mount(FFFSType.WORKERFS, { files: [new File([file], name)] }, IN_DIR)

    // 1. What's in the file (a file that makes ffprobe spin is stopped, not waited on forever)
    await ffmpeg.ffprobe(
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        input,
        '-o',
        '/probe.json',
      ],
      STUCK_MS,
    )
    let info: MediaInfo
    try {
      info = parseProbe((await ffmpeg.readFile('/probe.json', 'utf8')) as string)
    } catch {
      throw new JobError(explain(['Invalid data found']))
    }
    if (!info.video && !info.audio) throw new JobError(explain(['Invalid data found']))
    const plan = makePlan(info, { threaded: engine.threaded })

    // 2. Convert, watching the log for progress
    const log: string[] = []
    let last = Date.now()
    ffmpeg.on('log', ({ message }) => {
      last = Date.now()
      log.push(message)
      if (log.length > 200) log.splice(0, 100)
      const t = logTime(message)
      if (t !== null && plan.duration > 0) onProgress(Math.min(0.99, t / plan.duration))
    })
    const output = `/out.${plan.ext}`
    // ffprobe's -v error stays set in this ffmpeg, so set the level back to see progress
    const exec = ffmpeg.exec([
      '-hide_banner',
      '-loglevel',
      'info',
      ...plan.input,
      '-i',
      input,
      ...plan.args,
      output,
    ])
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
    const code = await Promise.race([exec, stuck])
    if (signal.aborted) throw new CancelledError()
    if (code !== 0) throw new JobError(explain(log))
    const data = (await ffmpeg.readFile(output)) as Uint8Array
    if (!data.byteLength) throw new JobError(explain(log))
    onProgress(1)
    return {
      blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: plan.mime }),
      ext: plan.ext,
      copied: Boolean(plan.copied),
      info,
      engine: 'ffmpeg',
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    // A fresh engine for every file: frees the memory straight away
    if (engine) stopEngine()
  }
}

/**
 * The fast way, or null when this file, these settings or this browser need
 * ffmpeg. A crash half way also gives null, so ffmpeg gets a go.
 */
async function attemptFast(
  file: File,
  makePlan: (info: MediaInfo) => FastPlan | null,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<JobResult | null> {
  if (!hasWebCodecs()) return null
  // Loaded only when used, so browsers without WebCodecs don't download it
  const fast = await import('./webcodecs').catch(() => null)
  if (!fast) return null
  const source = await fast.openFast(file)
  if (!source) return null
  try {
    const { info } = source
    if (!info.video && !info.audio) return null
    // A PlanError here (like a start after the end) is the same with ffmpeg, so it's shown
    const plan = makePlan(info)
    if (!plan) return null
    const blob = await fast.runFast(source, plan, onProgress, signal)
    return {
      blob,
      ext: plan.ext,
      copied: plan.video !== 'drop' && plan.video.copy,
      info,
      engine: 'webcodecs',
    }
  } catch (e) {
    if (signal.aborted) throw new CancelledError()
    if (e instanceof PlanError) throw e
    if (e instanceof fast.NotFast) console.info(`${e.message}; using ffmpeg`)
    else console.warn("The browser's encoder failed; trying ffmpeg", e)
    onProgress(0)
    return null
  } finally {
    source.dispose()
  }
}
