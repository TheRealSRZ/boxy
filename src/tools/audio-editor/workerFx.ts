/** Starting the effects worker (fxWorker.ts) and waiting for its answer */
import { AudioEditError, makeClip, type Clip, type Span } from './lib/clip'
import { CancelledError } from './lib/exporter'
import type { CompressorOptions, EchoOptions, EqOptions, GateOptions } from './lib/filters'
import type { LoudnessReport } from './lib/loudness'

export type FxOp =
  'measureLoudness' | 'normalizeLoudness' | 'equalize' | 'compress' | 'limit' | 'noiseGate' | 'echo'

export interface FxArgs {
  targetLufs: number
  ceilingDb: number
  eq: EqOptions
  compressor: CompressorOptions
  gate: GateOptions
  echo: EchoOptions
}

export interface FxRequest {
  op: FxOp
  channels: Float32Array[]
  sampleRate: number
  span: Span | null
  args: FxArgs
}

export type FxResponse =
  | {
      ok: true
      channels?: Float32Array[]
      sampleRate?: number
      report?: LoudnessReport
      gainDb?: number
      limited?: boolean
    }
  | { ok: false; message: string; fixable: boolean }

/** The browser wouldn't start a worker */
class WorkerStartError extends Error {}

export interface FxResult {
  clip?: Clip
  report?: LoudnessReport
  gainDb?: number
  limited?: boolean
}

/** The part of the clip the effect needs (the span, or everything), copied for the worker */
function request(clip: Clip, span: Span | null, op: FxOp, args: FxArgs): FxRequest {
  return { op, channels: clip.channels.slice(), sampleRate: clip.sampleRate, span, args }
}

/**
 * Run an effect in a worker. The clip's arrays are copied there (the
 * original stays untouched); the result's arrays come back without copying.
 */
export function runInWorker(
  clip: Clip,
  span: Span | null,
  op: FxOp,
  args: FxArgs,
  signal: AbortSignal,
): Promise<FxResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new CancelledError('Cancelled'))
    let worker: Worker
    try {
      worker = new Worker(new URL('./fxWorker.ts', import.meta.url), { type: 'module' })
    } catch {
      return reject(new WorkerStartError())
    }
    const stop = () => {
      worker.terminate()
      reject(new CancelledError('Cancelled'))
    }
    signal.addEventListener('abort', stop, { once: true })
    const done = () => {
      signal.removeEventListener('abort', stop)
      worker.terminate()
    }
    worker.onmessage = (e: MessageEvent<FxResponse>) => {
      done()
      const r = e.data
      if (!r.ok) {
        reject(r.fixable ? new AudioEditError(r.message) : new Error(r.message))
        return
      }
      resolve({
        clip: r.channels ? makeClip(r.channels, r.sampleRate ?? clip.sampleRate) : undefined,
        report: r.report,
        gainDb: r.gainDb,
        limited: r.limited,
      })
    }
    worker.onerror = (e) => {
      done()
      reject(new Error(e.message || 'The effects worker stopped'))
    }
    // Structured cloning copies the arrays, so the clip in undo history stays whole
    worker.postMessage(request(clip, span, op, args))
  })
}

/**
 * Run an effect in the worker, or here when this browser can't start one
 * (then it can't be cancelled midway).
 */
export async function runFx(
  clip: Clip,
  span: Span | null,
  op: FxOp,
  args: FxArgs,
  signal: AbortSignal,
): Promise<FxResult> {
  if (typeof Worker === 'undefined') return runHere(clip, span, op, args)
  try {
    return await runInWorker(clip, span, op, args, signal)
  } catch (e) {
    if (e instanceof WorkerStartError) return runHere(clip, span, op, args)
    throw e
  }
}

async function runHere(clip: Clip, span: Span | null, op: FxOp, args: FxArgs): Promise<FxResult> {
  const filters = await import('./lib/filters')
  const loudness = await import('./lib/loudness')
  switch (op) {
    case 'measureLoudness':
      return { report: loudness.measureLoudness(clip, span) }
    case 'normalizeLoudness': {
      const r = loudness.normalizeLoudness(clip, span, args.targetLufs, args.ceilingDb)
      return { clip: r.clip, gainDb: r.gainDb, limited: r.limited }
    }
    case 'equalize':
      return { clip: filters.equalize(clip, span, args.eq) }
    case 'compress':
      return { clip: filters.compress(clip, span, args.compressor) }
    case 'limit':
      return { clip: filters.limit(clip, span, args.ceilingDb) }
    case 'noiseGate':
      return { clip: filters.noiseGate(clip, span, args.gate) }
    case 'echo':
      return { clip: filters.echo(clip, span, args.echo) }
  }
}
