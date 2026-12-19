// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Tone and dynamics, done in plain JavaScript so results are the same everywhere. Pure functions. */
import type { Clip, Span } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface EqOptions {
  /** Low shelf at about 100 Hz, dB (-24..24) */
  bass: number
  /** Peaking band at about 1 kHz, dB */
  mid: number
  /** High shelf at about 8 kHz, dB */
  treble: number
  /** High-pass (removes rumble) cutoff in Hz; 0 = off */
  lowCut: number
  /** Low-pass (removes hiss) cutoff in Hz; 0 = off */
  highCut: number
}

export const FLAT_EQ: EqOptions = { bass: 0, mid: 0, treble: 0, lowCut: 0, highCut: 0 }

export function equalize(c: Clip, span: Span | null, o: EqOptions): Clip {
  return todo()
}

export interface CompressorOptions {
  thresholdDb: number
  ratio: number
  attackMs: number
  releaseMs: number
  /** Gain after compressing; null = automatic (bring the peak back up) */
  makeupDb: number | null
}

export const DEFAULT_COMPRESSOR: CompressorOptions = {
  thresholdDb: -18,
  ratio: 3,
  attackMs: 10,
  releaseMs: 150,
  makeupDb: null,
}

export function compress(c: Clip, span: Span | null, o: CompressorOptions): Clip {
  return todo()
}

/** Look-ahead limiter: no sample above `ceilingDb` */
export function limit(c: Clip, span: Span | null, ceilingDb: number): Clip {
  return todo()
}

export interface GateOptions {
  /** Quieter than this is turned down */
  thresholdDb: number
  /** How far it's turned down, dB (e.g. -40; -Infinity = silence) */
  reductionDb: number
  attackMs: number
  holdMs: number
  releaseMs: number
}

export const DEFAULT_GATE: GateOptions = {
  thresholdDb: -45,
  reductionDb: -40,
  attackMs: 5,
  holdMs: 80,
  releaseMs: 120,
}

export function noiseGate(c: Clip, span: Span | null, o: GateOptions): Clip {
  return todo()
}

export interface EchoOptions {
  delayMs: number
  /** 0..0.9 */
  feedback: number
  /** 0..1, how much echo is mixed in */
  mix: number
}

export const DEFAULT_ECHO: EchoOptions = { delayMs: 250, feedback: 0.35, mix: 0.3 }

/** Echo; the tail is cut at the span's end (the clip keeps its length) */
export function echo(c: Clip, span: Span | null, o: EchoOptions): Clip {
  return todo()
}
