// @ts-nocheck -- placeholder until this module is built; delete this line then
/**
 * Effects that keep the clip's length. Each takes a span (null = whole clip),
 * changes only that part and returns a new Clip. Pure functions.
 */
import type { Clip, Span } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export type FadeCurve = 'linear' | 'exponential' | 'logarithmic' | 's-curve'

/** Louder (+) or quieter (-), in decibels. Samples past ±1 are left for the exporter to clip. */
export function applyGain(c: Clip, span: Span | null, db: number): Clip {
  return todo()
}

/** Fade the span in (from silence) or out (to silence) */
export function fade(c: Clip, span: Span | null, direction: 'in' | 'out', curve: FadeCurve): Clip {
  return todo()
}

/** Fade the first `inSeconds` in and the last `outSeconds` of the span out */
export function fadeEnds(
  c: Clip,
  span: Span | null,
  inSeconds: number,
  outSeconds: number,
  curve: FadeCurve,
): Clip {
  return todo()
}

/** Make the span silent */
export function silenceSpan(c: Clip, span: Span | null): Clip {
  return todo()
}

/** Highest absolute sample value in the span, in dBFS (-Infinity for silence) */
export function peakDb(c: Clip, span: Span | null): number {
  return todo()
}

/** Scale so the loudest sample sits at `targetDb` dBFS (e.g. -1) */
export function normalizePeak(c: Clip, span: Span | null, targetDb: number): Clip {
  return todo()
}

export function reverse(c: Clip, span: Span | null): Clip {
  return todo()
}

/** Flip the waveform upside down */
export function invert(c: Clip, span: Span | null): Clip {
  return todo()
}

/** Remove a constant offset (DC) from each channel */
export function removeDc(c: Clip, span: Span | null): Clip {
  return todo()
}

/** Pan stereo: -1 all left, 0 unchanged, 1 all right (constant power). Mono clips are unchanged. */
export function balance(c: Clip, span: Span | null, pan: number): Clip {
  return todo()
}

/** One channel: the average of all of them */
export function toMono(c: Clip): Clip {
  return todo()
}

/** Two channels: mono is copied to both; more than two keeps the first two */
export function toStereo(c: Clip): Clip {
  return todo()
}

/** Left and right swapped (no change for mono) */
export function swapChannels(c: Clip): Clip {
  return todo()
}

/** A mono clip of channel `index` alone */
export function keepChannel(c: Clip, index: number): Clip {
  return todo()
}

/** The nearest sample to `index` (within `radius` samples) where channel 0 crosses zero */
export function nearestZeroCrossing(c: Clip, index: number, radius: number): number {
  return todo()
}
