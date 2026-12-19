// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Loudness as streaming services measure it (ITU-R BS.1770-4 / EBU R128). Pure functions. */
import type { Clip, Span } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface LoudnessReport {
  /** Integrated loudness in LUFS (-Infinity for silence) */
  integrated: number
  /** Estimated true peak in dBTP (4x oversampled) */
  truePeak: number
  /** Loudness range in LU */
  range: number
}

export function measureLoudness(c: Clip, span: Span | null): LoudnessReport {
  return todo()
}

export interface LoudnessResult {
  clip: Clip
  /** Gain applied, in dB */
  gainDb: number
  /** A limiter held peaks under `ceilingDb` (so the target was reached without clipping) */
  limited: boolean
}

/**
 * Change the span's level to `targetLufs` (e.g. -14 for streaming, -16 for
 * podcasts), keeping true peaks at or under `ceilingDb` with a limiter.
 */
export function normalizeLoudness(
  c: Clip,
  span: Span | null,
  targetLufs: number,
  ceilingDb = -1,
): LoudnessResult {
  return todo()
}
