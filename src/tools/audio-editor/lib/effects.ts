/**
 * Effects that keep the clip's length. Each takes a span (null = whole clip),
 * changes only that part and returns a new Clip. Pure functions.
 */
import { AudioEditError, clampSpan, clipLength, makeClip } from './clip'
import type { Clip, Span } from './clip'
import { averageChannels, matchChannels } from './edits'
import { copyChannels, dbToGain, gainToDb, withChannels } from './dsp-util'

export type FadeCurve = 'linear' | 'exponential' | 'logarithmic' | 's-curve'

/** Louder (+) or quieter (-), in decibels. Samples past ±1 are left for the exporter to clip. */
export function applyGain(c: Clip, span: Span | null, db: number): Clip {
  const s = clampSpan(c, span)
  if (db === 0 || s.end <= s.start) return c
  return scaleSpan(c, s, dbToGain(db))
}

/** Every sample of the span times `g` */
export function scaleSpan(c: Clip, s: Span, g: number): Clip {
  const out = copyChannels(c)
  for (const ch of out) for (let i = s.start; i < s.end; i++) ch[i] *= g
  return withChannels(c, out)
}

/** Below this the exponential fade counts as silent (its dB ramp starts here) */
const EXP_FLOOR_DB = -60
const EXP_FLOOR = dbToGain(EXP_FLOOR_DB)

/**
 * Gain of a fade-in at t (0..1, silence to full):
 * - linear: straight line
 * - exponential: a straight line in dB from -60 dB up (slow start, sounds
 *   even to the ear), shifted so it starts at true silence
 * - logarithmic: fast rise that slows down, log10(1 + 9t)
 * - s-curve: raised cosine, gentle at both ends
 * A fade-out is the same curve run backwards.
 */
export function fadeGain(curve: FadeCurve, t: number): number {
  switch (curve) {
    case 'exponential':
      return (Math.pow(10, ((1 - t) * EXP_FLOOR_DB) / 20) - EXP_FLOOR) / (1 - EXP_FLOOR)
    case 'logarithmic':
      return Math.log10(1 + 9 * t)
    case 's-curve':
      return 0.5 - 0.5 * Math.cos(Math.PI * t)
    default:
      return t
  }
}

/**
 * Fade chs[..][start..start+len) in place. A fade-in starts at exactly 0
 * and reaches full volume on the sample after it; a fade-out is its mirror
 * image and ends at exactly 0. Gains are worked out a block at a time and
 * shared by all channels; on long fades they're exact every 16 samples
 * with straight lines between (off by far less than a 24-bit step).
 */
function fadeInto(
  chs: Float32Array[],
  start: number,
  len: number,
  direction: 'in' | 'out',
  curve: FadeCurve,
): void {
  if (len <= 0) return
  const gainAt = (k: number) => {
    const t = (direction === 'in' ? k : len - 1 - k) / len
    return fadeGain(curve, t < 0 ? 0 : t > 1 ? 1 : t)
  }
  const BLOCK = 4096
  const step = len > 65536 ? 16 : 1
  const gains = new Float64Array(Math.min(BLOCK, len))
  for (let b = 0; b < len; b += BLOCK) {
    const m = Math.min(BLOCK, len - b)
    if (step === 1) {
      for (let k = 0; k < m; k++) gains[k] = gainAt(b + k)
    } else {
      for (let k = 0; k < m; k += step) {
        const g0 = gainAt(b + k)
        const d = (gainAt(b + k + step) - g0) / step
        const top = Math.min(m, k + step)
        for (let j = k; j < top; j++) gains[j] = g0 + d * (j - k)
      }
    }
    for (const ch of chs) {
      const o = start + b
      for (let k = 0; k < m; k++) ch[o + k] *= gains[k]
    }
  }
}

/** Fade the span in (from silence) or out (to silence) */
export function fade(c: Clip, span: Span | null, direction: 'in' | 'out', curve: FadeCurve): Clip {
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const out = copyChannels(c)
  fadeInto(out, s.start, s.end - s.start, direction, curve)
  return withChannels(c, out)
}

/**
 * Fade the first `inSeconds` in and the last `outSeconds` of the span out.
 * When the two together are longer than the span, both are shortened in
 * proportion so they meet without overlapping.
 */
export function fadeEnds(
  c: Clip,
  span: Span | null,
  inSeconds: number,
  outSeconds: number,
  curve: FadeCurve,
): Clip {
  const s = clampSpan(c, span)
  const len = s.end - s.start
  let a = Math.round(Math.max(0, inSeconds || 0) * c.sampleRate)
  let b = Math.round(Math.max(0, outSeconds || 0) * c.sampleRate)
  if (len <= 0 || a + b === 0) return c
  if (a + b > len) {
    const total = a + b
    a = Math.floor((len * a) / total)
    b = len - a
  }
  const out = copyChannels(c)
  fadeInto(out, s.start, a, 'in', curve)
  fadeInto(out, s.end - b, b, 'out', curve)
  return withChannels(c, out)
}

/** Make the span silent */
export function silenceSpan(c: Clip, span: Span | null): Clip {
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const out = copyChannels(c)
  for (const ch of out) ch.fill(0, s.start, s.end)
  return withChannels(c, out)
}

/** Highest absolute sample value in the span (linear, all channels) */
export function peakLevel(c: Clip, span: Span | null): number {
  const s = clampSpan(c, span)
  let peak = 0
  for (const ch of c.channels) {
    for (let i = s.start; i < s.end; i++) peak = Math.max(peak, Math.abs(ch[i]))
  }
  return peak
}

/** Highest absolute sample value in the span, in dBFS (-Infinity for silence) */
export function peakDb(c: Clip, span: Span | null): number {
  return gainToDb(peakLevel(c, span))
}

/** Scale so the loudest sample sits at `targetDb` dBFS (e.g. -1) */
export function normalizePeak(c: Clip, span: Span | null, targetDb: number): Clip {
  const s = clampSpan(c, span)
  const peak = peakLevel(c, s)
  if (peak === 0 || s.end <= s.start) return c
  return scaleSpan(c, s, dbToGain(targetDb) / peak)
}

export function reverse(c: Clip, span: Span | null): Clip {
  const s = clampSpan(c, span)
  if (s.end - s.start < 2) return c
  const out = copyChannels(c)
  for (const ch of out) ch.subarray(s.start, s.end).reverse()
  return withChannels(c, out)
}

/** Flip the waveform upside down */
export function invert(c: Clip, span: Span | null): Clip {
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const out = copyChannels(c)
  for (const ch of out) for (let i = s.start; i < s.end; i++) ch[i] = -ch[i]
  return withChannels(c, out)
}

/** Remove a constant offset (DC) from each channel: the span's average is taken off */
export function removeDc(c: Clip, span: Span | null): Clip {
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const out = copyChannels(c)
  for (const ch of out) {
    let sum = 0
    for (let i = s.start; i < s.end; i++) sum += ch[i]
    const mean = sum / (s.end - s.start)
    if (mean === 0) continue
    for (let i = s.start; i < s.end; i++) ch[i] -= mean
  }
  return withChannels(c, out)
}

/**
 * Pan stereo: -1 all left, 0 unchanged, 1 all right (constant power). Mono clips are unchanged.
 * Gains follow a sin/cos law scaled so 0 leaves both sides as they are:
 * at ±1 one side is silent and the other is +3 dB (anything over full
 * scale is left for the exporter to clip). Only the first two channels
 * are changed.
 */
export function balance(c: Clip, span: Span | null, pan: number): Clip {
  const s = clampSpan(c, span)
  const p = Math.max(-1, Math.min(1, pan || 0))
  if (c.channels.length < 2 || p === 0 || s.end <= s.start) return c
  const angle = ((p + 1) * Math.PI) / 4
  const gl = Math.cos(angle) * Math.SQRT2
  const gr = Math.sin(angle) * Math.SQRT2
  const l = c.channels[0].slice()
  const r = c.channels[1].slice()
  for (let i = s.start; i < s.end; i++) {
    l[i] *= gl
    r[i] *= gr
  }
  return makeClip([l, r, ...c.channels.slice(2)], c.sampleRate)
}

/** One channel: the average of all of them */
export function toMono(c: Clip): Clip {
  if (c.channels.length === 1) return c
  return makeClip([averageChannels(c.channels)], c.sampleRate)
}

/** Two channels: mono is copied to both; more than two keeps the first two */
export function toStereo(c: Clip): Clip {
  if (c.channels.length === 1) {
    return makeClip([c.channels[0], c.channels[0].slice()], c.sampleRate)
  }
  return matchChannels(makeClip(c.channels.slice(0, 2), c.sampleRate), 2)
}

/** Left and right swapped (no change for mono) */
export function swapChannels(c: Clip): Clip {
  if (c.channels.length < 2) return c
  return makeClip([c.channels[1], c.channels[0], ...c.channels.slice(2)], c.sampleRate)
}

/** A mono clip of channel `index` alone */
export function keepChannel(c: Clip, index: number): Clip {
  const ch = c.channels[index]
  if (!ch) throw new AudioEditError(`This sound has no channel ${index + 1}.`)
  return makeClip([ch], c.sampleRate)
}

/**
 * The nearest sample to `index` (within `radius` samples) where channel 0
 * crosses zero: a sample that is exactly 0, or the first sample after the
 * sign changes. `index` itself when there's none in reach.
 */
export function nearestZeroCrossing(c: Clip, index: number, radius: number): number {
  const x = c.channels[0]
  const n = clipLength(c)
  const at = Math.max(0, Math.min(n, Math.round(index)))
  const r = Math.max(0, Math.floor(radius))
  const crosses = (i: number) =>
    i >= 0 && i < n && (x[i] === 0 || (i > 0 && x[i - 1] < 0 !== x[i] < 0 && x[i - 1] !== 0))
  for (let d = 0; d <= r; d++) {
    if (crosses(at - d)) return at - d
    if (d > 0 && crosses(at + d)) return at + d
  }
  return at
}
