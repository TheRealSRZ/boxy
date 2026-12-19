/** Loudness as streaming services measure it (ITU-R BS.1770-4 / EBU R128). Pure functions. */
import { AudioEditError, clampSpan } from './clip'
import type { Clip, Span } from './clip'
import type { Biquad } from './dsp-biquad'
import { truePeakLevel } from './dsp-truepeak'
import { gainToDb } from './dsp-util'
import { scaleSpan } from './effects'
import { limitPeaks } from './filters'

export interface LoudnessReport {
  /** Integrated loudness in LUFS (-Infinity for silence) */
  integrated: number
  /** Estimated true peak in dBTP (4x oversampled) */
  truePeak: number
  /** Loudness range in LU */
  range: number
}

/**
 * The two K-weighting filters for any sample rate: a high shelf (+4 dB
 * above about 1.7 kHz, the head's effect) and a high-pass (RLB, about
 * 38 Hz). Derived from their analogue prototypes as in libebur128, so at
 * 48 kHz they match the coefficients printed in BS.1770 exactly.
 */
export function kWeighting(rate: number): [Biquad, Biquad] {
  // Stage 1: high shelf
  let f0 = 1681.974450955533
  const G = 3.999843853973347
  let Q = 0.7071752369554196
  let K = Math.tan((Math.PI * f0) / rate)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  let a0 = 1 + K / Q + K * K
  const shelf = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  }
  // Stage 2: high-pass
  f0 = 38.13547087602444
  Q = 0.5003270373238773
  K = Math.tan((Math.PI * f0) / rate)
  a0 = 1 + K / Q + K * K
  const highpass = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  }
  return [shelf, highpass]
}

/**
 * Channel weights: 1 for left, right and centre; 1.41 for the surrounds of
 * 5.0 and 5.1 sound (order L R C Ls Rs, or L R C LFE Ls Rs with the LFE
 * ignored). Other layouts count every channel as 1.
 */
function channelWeights(count: number): number[] {
  if (count === 5) return [1, 1, 1, 1.41, 1.41]
  if (count === 6) return [1, 1, 1, 0, 1.41, 1.41]
  return Array.from({ length: count }, () => 1)
}

const toLufs = (meanSquare: number) =>
  meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : -Infinity
const fromLufs = (lufs: number) => Math.pow(10, (lufs + 0.691) / 10)

/**
 * Weighted K-filtered energy of each 100 ms piece of the span, plus where
 * the pieces start (edges[k]..edges[k + 1] is piece k). Blocks are made of
 * 4 pieces (400 ms, 75% overlap) and short-term windows of 30 (3 s).
 */
function pieceEnergies(c: Clip, s: Span) {
  const hop = c.sampleRate / 10
  const pieces = Math.floor((s.end - s.start) / hop)
  const edges = new Float64Array(pieces + 1)
  for (let k = 0; k <= pieces; k++) edges[k] = s.start + Math.round(k * hop)
  const energy = new Float64Array(pieces)
  if (!pieces) return { edges, energy }
  const [shelf, highpass] = kWeighting(c.sampleRate)
  const weights = channelWeights(c.channels.length)
  c.channels.forEach((x, ch) => {
    const w = weights[ch]
    if (!w) return
    // Both filters inline, double-precision state
    const { b0: sb0, b1: sb1, b2: sb2, a1: sa1, a2: sa2 } = shelf
    const { b0: hb0, b1: hb1, b2: hb2, a1: ha1, a2: ha2 } = highpass
    let s1 = 0
    let s2 = 0
    let h1 = 0
    let h2 = 0
    for (let k = 0; k < pieces; k++) {
      const a = edges[k]
      const b = edges[k + 1]
      let sum = 0
      for (let i = a; i < b; i++) {
        const v = x[i]
        const y = sb0 * v + s1
        s1 = sb1 * v - sa1 * y + s2
        s2 = sb2 * v - sa2 * y
        const z = hb0 * y + h1
        h1 = hb1 * y - ha1 * z + h2
        h2 = hb2 * y - ha2 * z
        sum += z * z
      }
      energy[k] += w * sum
      // Flush tiny state values so long silences stay fast
      if (Math.abs(s1) < 1e-30) s1 = 0
      if (Math.abs(s2) < 1e-30) s2 = 0
      if (Math.abs(h1) < 1e-30) h1 = 0
      if (Math.abs(h2) < 1e-30) h2 = 0
    }
  })
  return { edges, energy }
}

/** Mean-square loudness of windows `size` pieces long, one per piece */
function windows(edges: Float64Array, energy: Float64Array, size: number): Float64Array {
  const count = energy.length - size + 1
  if (count <= 0) return new Float64Array(0)
  const out = new Float64Array(count)
  let sum = 0
  for (let k = 0; k < size - 1; k++) sum += energy[k]
  for (let j = 0; j < count; j++) {
    sum += energy[j + size - 1]
    out[j] = sum / (edges[j + size] - edges[j])
    sum -= energy[j]
  }
  return out
}

/** Integrated loudness from 400 ms block energies (two-stage gating) */
function gatedLoudness(blocks: Float64Array): number {
  const absGate = fromLufs(-70)
  let sum = 0
  let n = 0
  for (const z of blocks) {
    if (z > absGate) {
      sum += z
      n++
    }
  }
  if (!n) return -Infinity
  const relGate = (sum / n) * Math.pow(10, -10 / 10)
  sum = 0
  n = 0
  for (const z of blocks) {
    if (z > absGate && z > relGate) {
      sum += z
      n++
    }
  }
  return n ? toLufs(sum / n) : -Infinity
}

/** Loudness range (EBU Tech 3342) from 3 s short-term window energies */
function loudnessRange(short: Float64Array): number {
  const absGate = fromLufs(-70)
  let sum = 0
  let n = 0
  for (const z of short) {
    if (z > absGate) {
      sum += z
      n++
    }
  }
  if (!n) return 0
  const relGate = (sum / n) * Math.pow(10, -20 / 10)
  const kept: number[] = []
  for (const z of short) if (z > absGate && z > relGate) kept.push(toLufs(z))
  if (kept.length < 2) return 0
  kept.sort((a, b) => a - b)
  const at = (p: number) => {
    // Linear interpolation between the closest ranks
    const pos = (kept.length - 1) * p
    const lo = Math.floor(pos)
    const hi = Math.min(kept.length - 1, lo + 1)
    return kept[lo] + (kept[hi] - kept[lo]) * (pos - lo)
  }
  return Math.max(0, at(0.95) - at(0.1))
}

/** Integrated loudness alone (no true peak or range), LUFS */
export function integratedLoudness(c: Clip, span: Span | null): number {
  const s = clampSpan(c, span)
  const { edges, energy } = pieceEnergies(c, s)
  return gatedLoudness(windows(edges, energy, 4))
}

export function measureLoudness(c: Clip, span: Span | null): LoudnessReport {
  const s = clampSpan(c, span)
  const { edges, energy } = pieceEnergies(c, s)
  const integrated = gatedLoudness(windows(edges, energy, 4))
  const range = loudnessRange(windows(edges, energy, 30))
  const truePeak = gainToDb(truePeakLevel(c.channels, s.start, s.end))
  return { integrated, truePeak, range }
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
 *
 * When the gain alone would push true peaks over the ceiling, a true-peak
 * look-ahead limiter holds them down. Limiting takes away a little
 * loudness, so the gain is then raised and the limiter run again (three
 * rounds at most) to land within 0.1 LU of the target. Very peaky sound
 * that would need more than 6 dB of extra limiting stays a little under
 * the target rather than being squashed; measure the result to show what
 * it reached. `gainDb` is the gain before limiting.
 */
export function normalizeLoudness(
  c: Clip,
  span: Span | null,
  targetLufs: number,
  ceilingDb = -1,
): LoudnessResult {
  const s = clampSpan(c, span)
  const before = measureLoudness(c, s)
  if (before.integrated === -Infinity) {
    throw new AudioEditError(
      'This part is too quiet or too short (under half a second) to measure its loudness. Select more of the sound.',
    )
  }
  let gainDb = targetLufs - before.integrated
  if (before.truePeak + gainDb <= ceilingDb) {
    return { clip: scaleSpan(c, s, Math.pow(10, gainDb / 20)), gainDb, limited: false }
  }
  // Each round: gain, limit, measure. The next gain comes from how much
  // the last change in gain actually moved the loudness (the limiter eats
  // part of it), never more than 6 dB past the plain gain.
  const ceil = Math.pow(10, ceilingDb / 20)
  const maxGain = gainDb + 6
  let clip = c
  let prevGain = NaN
  let prevGot = NaN
  for (let round = 0; round < 3; round++) {
    const louder = scaleSpan(c, s, Math.pow(10, gainDb / 20))
    clip = limitPeaks(louder, s, ceilingDb, { truePeak: true })
    // The gain changes inside the limiter can leave an in-between peak a
    // hair over; a tiny straight gain change settles it
    // (in place: the limiter's output arrays are new and ours alone)
    const peak = truePeakLevel(clip.channels, s.start, s.end)
    if (peak > ceil) {
      const g = ceil / peak
      for (const ch of clip.channels) for (let i = s.start; i < s.end; i++) ch[i] *= g
    }
    const got = integratedLoudness(clip, s)
    const short = targetLufs - got
    if (round === 2 || Math.abs(short) < 0.1 || !Number.isFinite(short)) break
    let step = short
    const moved = got - prevGot
    if (Number.isFinite(moved) && Math.abs(moved) > 1e-3) {
      step = short * Math.max(1, Math.min(5, (gainDb - prevGain) / moved))
    }
    prevGain = gainDb
    prevGot = got
    gainDb = Math.min(maxGain, gainDb + step)
    if (gainDb === prevGain) break
  }
  return { clip, gainDb, limited: true }
}
