/** Small helpers shared by the sound-processing modules. Pure functions. */
import { AudioEditError, MAX_SAMPLES, makeClip } from './clip'
import type { Clip } from './clip'

export const dbToGain = (db: number) => Math.pow(10, db / 20)

/** Linear gain to dB; 0 gives -Infinity */
export const gainToDb = (g: number) => (g > 0 ? 20 * Math.log10(g) : -Infinity)

/** Samples in `ms` milliseconds at `rate` (at least `min`) */
export const msToSamples = (ms: number, rate: number, min = 0) =>
  Math.max(min, Math.round((ms * rate) / 1000))

/** Copies of every channel, ready to be changed in place (the input clip stays untouched) */
export function copyChannels(c: Clip): Float32Array[] {
  return c.channels.map((ch) => ch.slice())
}

/** A new clip from changed channel copies, same rate */
export function withChannels(c: Clip, channels: Float32Array[]): Clip {
  return makeClip(channels, c.sampleRate)
}

function rateText(rate: number): string {
  return `${(rate / 1000).toLocaleString('en', { maximumFractionDigits: 3 })} kHz`
}

/** Throws a friendly error when two clips can't be joined because their rates differ */
export function checkSameRate(a: Clip, b: Clip): void {
  if (a.sampleRate !== b.sampleRate) {
    throw new AudioEditError(
      `The added sound is ${rateText(b.sampleRate)} but this one is ${rateText(a.sampleRate)}. ` +
        'Convert it to the same sample rate first, then add it again.',
    )
  }
}

/** Throws a friendly error when a clip of `length` samples per channel would be too big */
export function checkSize(length: number, channels: number): void {
  if (length * channels > MAX_SAMPLES) {
    throw new AudioEditError(
      'That would make the sound too long to edit here. Remove some of it first, or edit it in parts.',
    )
  }
}

/**
 * Blend the first and last `fadeLen` samples of out[start..end) with the
 * original, so a processed span joins the untouched sound on either side
 * without a click. Edges at the very start or end of the clip are left as
 * they are (there is nothing to join to). Linear, because the processed
 * and original sound are closely related (equal-power would bulge).
 */
export function blendEdges(
  orig: Float32Array,
  out: Float32Array,
  start: number,
  end: number,
  fadeLen: number,
): void {
  const f = Math.min(fadeLen, Math.floor((end - start) / 2))
  if (f <= 0) return
  if (start > 0) {
    for (let i = 0; i < f; i++) {
      const w = (i + 0.5) / f
      const j = start + i
      out[j] = orig[j] + (out[j] - orig[j]) * w
    }
  }
  if (end < orig.length) {
    for (let i = 0; i < f; i++) {
      const w = (i + 0.5) / f
      const j = end - 1 - i
      out[j] = orig[j] + (out[j] - orig[j]) * w
    }
  }
}
