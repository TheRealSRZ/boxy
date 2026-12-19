/**
 * Tone and dynamics, done in plain JavaScript so results are the same everywhere. Pure functions.
 *
 * Joining the processed span to the rest: filters (EQ, compressor, gate)
 * first run over up to 100 ms of sound just before the span without
 * keeping the result, so they're settled when the span starts, and then
 * the first and last 5 ms of the span are crossfaded with the original
 * sound. That way a span edited in the middle of a clip has no click at
 * either end. (Edges at the very start or end of the clip aren't blended.)
 * The limiter is the exception: it never crossfades, so its ceiling
 * holds right up to the edges.
 */
import { AudioEditError, clampSpan, clipLength } from './clip'
import type { Clip, Span } from './clip'
import { biquad, BUTTERWORTH_4, runBiquad, runBiquad2 } from './dsp-biquad'
import type { Biquad } from './dsp-biquad'
import { INTERP_GAIN, interPeaks } from './dsp-truepeak'
import { blendEdges, copyChannels, dbToGain, msToSamples, withChannels } from './dsp-util'

/** Length of the crossfade with the original at the span's edges */
const EDGE_MS = 5
/** Sound before the span used to settle a filter */
const WARMUP_MS = 100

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

const clampDb = (db: number) => Math.max(-24, Math.min(24, db || 0))

/**
 * The biquads an EQ setting needs, in order. Bands at 0 dB and cuts that
 * are off (or past what the sample rate can hold) are left out. Low and
 * high cut are 4th-order Butterworth (24 dB per octave).
 */
export function eqStages(rate: number, o: EqOptions): Biquad[] {
  const nyquist = rate / 2
  const lowCut = o.lowCut > 0 ? o.lowCut : 0
  const highCut = o.highCut > 0 && o.highCut < nyquist * 0.98 ? o.highCut : 0
  if (lowCut && highCut && lowCut >= highCut) {
    throw new AudioEditError('The low cut must be lower than the high cut. Change one of them.')
  }
  if (lowCut >= nyquist * 0.98) {
    throw new AudioEditError(
      `The low cut must be under ${Math.round(nyquist * 0.98)} Hz for this sound. Lower it and try again.`,
    )
  }
  const stages: Biquad[] = []
  if (lowCut) for (const q of BUTTERWORTH_4) stages.push(biquad('highpass', rate, lowCut, q))
  const bass = clampDb(o.bass)
  const mid = clampDb(o.mid)
  const treble = clampDb(o.treble)
  if (bass) stages.push(biquad('lowshelf', rate, 100, Math.SQRT1_2, bass))
  if (mid) stages.push(biquad('peaking', rate, 1000, 0.9, mid))
  // Keep the treble shelf under the Nyquist frequency on low-rate sound
  if (treble)
    stages.push(biquad('highshelf', rate, Math.min(8000, rate * 0.4), Math.SQRT1_2, treble))
  if (highCut) for (const q of BUTTERWORTH_4) stages.push(biquad('lowpass', rate, highCut, q))
  return stages
}

export function equalize(c: Clip, span: Span | null, o: EqOptions): Clip {
  const s = clampSpan(c, span)
  const stages = eqStages(c.sampleRate, o)
  if (!stages.length || s.end <= s.start) return c
  const warm = Math.min(s.start, msToSamples(WARMUP_MS, c.sampleRate))
  const edge = msToSamples(EDGE_MS, c.sampleRate, 1)
  const out = copyChannels(c)
  const BLOCK = 4096
  // Channels go in pairs (faster); an odd one out goes alone
  for (let p = 0; p < out.length; p += 2) {
    const pair = p + 1 < out.length
    const L = out[p]
    const R = pair ? out[p + 1] : out[p]
    const stL = stages.map(() => new Float64Array(2))
    const stR = stages.map(() => new Float64Array(2))
    // Settle on the sound before the span (copies, thrown away)
    const preL = c.channels[p].slice(s.start - warm, s.start)
    const preR = pair ? c.channels[p + 1].slice(s.start - warm, s.start) : preL
    for (let f = 0; f < stages.length; f++) {
      runBiquad(stages[f], preL, 0, warm, stL[f])
      if (pair) runBiquad(stages[f], preR, 0, warm, stR[f])
    }
    // Then the span in blocks, every stage on a block while it's in cache
    for (let a = s.start; a < s.end; a += BLOCK) {
      const b = Math.min(s.end, a + BLOCK)
      for (let f = 0; f < stages.length; f++) {
        if (pair) runBiquad2(stages[f], L, R, a, b, stL[f], stR[f])
        else runBiquad(stages[f], L, a, b, stL[f])
      }
    }
  }
  out.forEach((ch, idx) => blendEdges(c.channels[idx], ch, s.start, s.end, edge))
  return withChannels(c, out)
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

/** Width of the compressor's soft knee, dB */
const KNEE_DB = 6

/** Coefficient for one-pole smoothing with time constant `ms` */
const smoothing = (ms: number, rate: number) => (ms > 0 ? Math.exp(-1 / ((ms / 1000) * rate)) : 0)

/**
 * Feed-forward compressor. The detector follows the peak of all channels
 * together (so the stereo image stays put), the gain computer has a 6 dB
 * soft knee, and the gain reduction is smoothed in dB with separate attack
 * and release times. Automatic makeup brings the span's peak back to where
 * it was.
 */
export function compress(c: Clip, span: Span | null, o: CompressorOptions): Clip {
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const rate = c.sampleRate
  const T = o.thresholdDb
  const R = Math.max(1, o.ratio || 1)
  if (R === 1 && (o.makeupDb === null || o.makeupDb === 0)) return c
  const slope = 1 / R - 1
  const kneeLow = dbToGain(T - KNEE_DB / 2)
  const chs = c.channels
  const count = chs.length
  const out = copyChannels(c)
  const LN10_20 = Math.LN10 / 20

  // Gain reduction (dB, <= 0) wanted for a sample level (linear)
  const DB = 20 / Math.LN10
  const computer = (level: number) => {
    if (level <= kneeLow) return 0
    const over = DB * Math.log(level) - T
    if (2 * over <= KNEE_DB) {
      const k = over + KNEE_DB / 2
      return k > 0 ? (slope * k * k) / (2 * KNEE_DB) : 0
    }
    return slope * over
  }

  // The detector works on tiny blocks (about 0.17 ms: 8 samples at
  // 48 kHz), taking their peak, and the gain glides in a straight line
  // across each block. Far shorter than any attack time, and it saves
  // most of the log/exp work.
  const B = Math.max(1, Math.floor(rate / 6000))
  const aA = Math.pow(smoothing(o.attackMs, rate), B)
  const aR = Math.pow(smoothing(o.releaseMs, rate), B)
  const c0 = chs[0]
  const c1 = count > 1 ? chs[1] : chs[0]
  let gs = 0 // smoothed gain reduction, dB
  let gPrev = 1 // linear gain at the end of the last block
  // Peaks of the span before and after, for automatic makeup
  let before = 0
  let after = 0
  // Blocks line up with the span's start; the warm-up ones come before it
  const from = s.start - B * Math.floor(Math.min(s.start, msToSamples(WARMUP_MS, rate)) / B)
  for (let i0 = from; i0 < s.end; i0 += B) {
    const i1 = Math.min(s.end, i0 + B)
    const inSpan = i0 >= s.start
    // Peak of all channels over the block
    let level = 0
    // (Math.abs/max compile to branch-free code: much faster on noisy sound)
    for (let i = i0; i < i1; i++) level = Math.max(level, Math.abs(c0[i]), Math.abs(c1[i]))
    for (let ch = 2; ch < count; ch++) {
      const x = chs[ch]
      for (let i = i0; i < i1; i++) level = Math.max(level, Math.abs(x[i]))
    }
    if (inSpan && level > before) before = level
    const gc = computer(level)
    if (gc === 0 && gs === 0 && gPrev === 1) {
      if (inSpan && level > after) after = level
      continue
    }
    gs = gc < gs ? aA * gs + (1 - aA) * gc : aR * gs + (1 - aR) * gc
    if (gs > -1e-6) gs = 0 // under a millionth of a dB: done
    const g = gs === 0 ? 1 : Math.exp(gs * LN10_20)
    if (inSpan) {
      const step = (g - gPrev) / B
      for (let ch = 0; ch < count; ch++) {
        const y = out[ch]
        for (let i = i0; i < i1; i++) {
          after = Math.max(after, Math.abs((y[i] *= gPrev + step * (i - i0 + 1))))
        }
      }
    }
    gPrev = g
  }

  // Makeup gain over the whole span
  let makeup = 1
  if (o.makeupDb === null) {
    if (after > 0) makeup = before / after
  } else {
    makeup = dbToGain(o.makeupDb)
  }
  const edge = msToSamples(EDGE_MS, rate, 1)
  for (let ch = 0; ch < count; ch++) {
    const b = out[ch]
    if (makeup !== 1) for (let i = s.start; i < s.end; i++) b[i] *= makeup
    blendEdges(chs[ch], b, s.start, s.end, edge)
  }
  return withChannels(c, out)
}

/** Look-ahead limiter: no sample above `ceilingDb` */
export function limit(c: Clip, span: Span | null, ceilingDb: number): Clip {
  return limitPeaks(c, span, ceilingDb)
}

export interface LimiterOptions {
  /** How far ahead it looks, ms (also how long the gain takes to come down) */
  lookaheadMs: number
  /** How quickly the gain recovers after a peak, ms (time constant) */
  releaseMs: number
  /** Also hold the in-between (4x oversampled) peaks down, for true-peak limits */
  truePeak: boolean
}

const DEFAULT_LIMITER: LimiterOptions = { lookaheadMs: 5, releaseMs: 50, truePeak: false }

/**
 * The limiter. For each sample it works out the gain that would keep it
 * under the ceiling, takes the smallest of those over the look-ahead
 * window, lets it recover with a smooth release, and averages it over the
 * look-ahead length. Every gain in that average is already low enough for
 * the peak it's heading for, so the peak always comes out under the
 * ceiling, and the gain glides down instead of jumping. A hard clamp at
 * the largest 32-bit float under the ceiling catches rounding.
 *
 * The span's own samples are processed with no crossfade at its edges, so
 * the ceiling holds everywhere in it.
 */
export function limitPeaks(
  c: Clip,
  span: Span | null,
  ceilingDb: number,
  options: Partial<LimiterOptions> = {},
): Clip {
  const o = { ...DEFAULT_LIMITER, ...options }
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const ceil = dbToGain(Math.min(ceilingDb, 0))
  const chs = c.channels
  const count = chs.length
  const L = msToSamples(o.lookaheadMs, c.sampleRate, 1)
  const relCoef = 1 - smoothing(o.releaseMs, c.sampleRate)

  // The loudest sample in and near each 64-sample chunk. A chunk is "hot"
  // when some sample in it may need turning down (for true peaks: when an
  // in-between point near it could be over the ceiling). Cold stretches
  // are skipped once the gain is back at 1.
  const CHUNK = 64
  const chunks = Math.ceil((s.end - s.start) / CHUNK)
  const max = new Float32Array(chunks)
  for (let ch = 0; ch < count; ch++) {
    const x = chs[ch]
    for (let k = 0; k < chunks; k++) {
      const a = s.start + k * CHUNK
      const b = Math.min(s.end, a + CHUNK)
      let m = max[k]
      for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i]))
      max[k] = m
    }
  }
  const hot = new Uint8Array(chunks)
  for (let k = 0; k < chunks; k++) {
    // Edge chunks also depend on the samples outside the span
    const near = k === 0 || k === chunks - 1 ? Infinity : Math.max(max[k - 1], max[k], max[k + 1])
    hot[k] = max[k] > ceil || (o.truePeak && near * INTERP_GAIN > ceil) ? 1 : 0
  }

  // Sliding minimum of the wanted gain over the last L samples: a
  // monotonic queue in ring buffers. Samples that need no gain change
  // (most of them) never enter it; an empty queue means a gain of 1.
  const size = L + 1
  const qIdx = new Float64Array(size)
  const qVal = new Float64Array(size)
  let qHead = 0
  let qLen = 0
  // The last L released gains, for the moving average
  const box = new Float64Array(L).fill(1)
  let boxSum = L
  let boxPos = 0
  let ones = L // how many of the last released gains in a row were 1
  let held = 1 // released gain

  const out = copyChannels(c)
  const top = float32AtMost(ceil)
  // For true peaks: the loudest in-between point after each sample of the
  // current chunk (all channels)
  const tpMax = new Float32Array(CHUNK)
  const tpTmp = new Float32Array(CHUNK)
  let tpChunk = -1
  const lastK = s.end + L - 1
  for (let k = s.start; k < lastK; k++) {
    let want = 1
    if (k < s.end) {
      const chunk = ((k - s.start) / CHUNK) | 0
      if (!hot[chunk]) {
        // Nothing to do here. If the gain is fully back at 1 (so every
        // output so far is untouched), jump to the end of the chunk.
        if (qLen === 0 && ones >= L) {
          k = Math.min(s.end, s.start + (chunk + 1) * CHUNK) - 1
          continue
        }
      } else {
        // Gain sample k wants: under the ceiling with its loudest channel
        let d = 0
        for (let ch = 0; ch < count; ch++) d = Math.max(d, Math.abs(chs[ch][k]))
        if (o.truePeak) {
          // In-between points of the whole chunk, worked out on entering it
          if (tpChunk !== chunk) {
            tpChunk = chunk
            const a = s.start + chunk * CHUNK
            const b = Math.min(s.end, a + CHUNK)
            tpMax.fill(0)
            for (let ch = 0; ch < count; ch++) {
              interPeaks(chs[ch], a, b, tpTmp)
              for (let i = 0; i < b - a; i++) tpMax[i] = Math.max(tpMax[i], tpTmp[i])
            }
          }
          d = Math.max(d, tpMax[k - s.start - chunk * CHUNK])
        }
        if (d > ceil) want = ceil / d
      }
    }
    if (want < 1) {
      // Push, dropping larger values behind it
      while (qLen > 0) {
        let back = qHead + qLen - 1
        if (back >= size) back -= size
        if (qVal[back] < want) break
        qLen--
      }
      let tail = qHead + qLen
      if (tail >= size) tail -= size
      qIdx[tail] = k
      qVal[tail] = want
      qLen++
    }
    // Drop entries older than the window
    while (qLen > 0 && qIdx[qHead] <= k - L) {
      qHead = qHead + 1 === size ? 0 : qHead + 1
      qLen--
    }
    const minGain = qLen > 0 ? qVal[qHead] : 1 // minimum over [k - L + 1, k]
    // Release: drop straight away, recover smoothly
    if (minGain < held) held = minGain
    else if (held < 1) held += (minGain - held) * relCoef
    if (minGain === 1 && held > 1 - 1e-4) held = 1 // within 0.001 dB: back to untouched
    ones = held === 1 ? ones + 1 : 0
    // Moving average over L samples
    boxSum += held - box[boxPos]
    box[boxPos] = held
    boxPos = boxPos + 1 === L ? 0 : boxPos + 1
    if (ones >= L) boxSum = L // all ones: drop any rounding drift
    const j = k - L + 1
    if (j < s.start) continue
    const g = boxSum / L
    if (g >= 1) continue
    for (let ch = 0; ch < count; ch++) {
      // The clamp only catches rounding
      const y = chs[ch][j] * g
      out[ch][j] = Math.min(top, Math.max(-top, y))
    }
  }
  return withChannels(c, out)
}

/** The largest 32-bit float at or under x (so storing it can't round up past x) */
export function float32AtMost(x: number): number {
  const f = new Float32Array([x])
  if (f[0] > x) {
    const bits = new Int32Array(f.buffer)
    bits[0] += f[0] > 0 ? -1 : 1
  }
  return f[0]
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

/**
 * Noise gate. It looks `attackMs` ahead, so it is already open when a
 * sound starts. While the peak of all channels is over the threshold (and
 * for `holdMs` after) the gain is 1; otherwise it falls to the reduction.
 * The gain moves in straight lines: up over `attackMs`, down over
 * `releaseMs`.
 */
export function noiseGate(c: Clip, span: Span | null, o: GateOptions): Clip {
  const s = clampSpan(c, span)
  if (s.end <= s.start) return c
  const rate = c.sampleRate
  const n = clipLength(c)
  const thr = dbToGain(o.thresholdDb)
  const floor = Math.min(1, o.reductionDb === -Infinity ? 0 : dbToGain(Math.min(0, o.reductionDb)))
  if (floor >= 1) return c
  const A = msToSamples(o.attackMs, rate, 1)
  const H = msToSamples(o.holdMs, rate)
  const R = msToSamples(o.releaseMs, rate, 1)
  const up = (1 - floor) / A
  const down = (1 - floor) / R
  const chs = c.channels
  const count = chs.length
  const levelAt = (i: number) => {
    if (i >= n) return 0
    let m = 0
    for (let ch = 0; ch < count; ch++) {
      const v = Math.abs(chs[ch][i])
      if (v > m) m = v
    }
    return m
  }

  const out = copyChannels(c)
  const warm = Math.min(s.start, A + H + R + msToSamples(WARMUP_MS, rate))
  const from = s.start - warm
  let g = levelAt(from + A) >= thr ? 1 : floor
  let hold = 0
  for (let i = from; i < s.end; i++) {
    let target = floor
    if (levelAt(i + A) >= thr) {
      hold = H
      target = 1
    } else if (hold > 0) {
      hold--
      target = 1
    }
    if (g < target) g = g + up > target ? target : g + up
    else if (g > target) g = g - down < target ? target : g - down
    if (i < s.start || g === 1) continue
    for (let ch = 0; ch < count; ch++) out[ch][i] *= g
  }
  const edge = msToSamples(EDGE_MS, rate, 1)
  for (let ch = 0; ch < count; ch++) blendEdges(chs[ch], out[ch], s.start, s.end, edge)
  return withChannels(c, out)
}

export interface EchoOptions {
  delayMs: number
  /** 0..0.9 */
  feedback: number
  /** 0..1, how much echo is mixed in */
  mix: number
}

export const DEFAULT_ECHO: EchoOptions = { delayMs: 250, feedback: 0.35, mix: 0.3 }

/**
 * Echo; the tail is cut at the span's end (the clip keeps its length).
 * The original sound stays at full level and the echoes (a delay line
 * feeding back into itself) are added at `mix`. The echoes fade out over
 * the last 5 ms of the span so the cut doesn't click.
 */
export function echo(c: Clip, span: Span | null, o: EchoOptions): Clip {
  const s = clampSpan(c, span)
  const mix = Math.max(0, Math.min(1, o.mix || 0))
  const fb = Math.max(0, Math.min(0.9, o.feedback || 0))
  const D = msToSamples(o.delayMs, c.sampleRate, 1)
  if (s.end <= s.start || mix === 0 || D >= s.end - s.start) return c
  const fadeLen = Math.min(msToSamples(EDGE_MS, c.sampleRate, 1), s.end - s.start)
  const fadeFrom = s.end - fadeLen
  const buf = new Float64Array(D)
  const out = copyChannels(c)
  out.forEach((y, idx) => {
    const x = c.channels[idx]
    buf.fill(0)
    let p = 0
    for (let i = s.start; i < s.end; i++) {
      const e = buf[p]
      buf[p] = x[i] + fb * e
      p = p + 1 === D ? 0 : p + 1
      const w = i < fadeFrom ? mix : (mix * (s.end - i - 0.5)) / fadeLen
      y[i] = x[i] + w * e
    }
  })
  return withChannels(c, out)
}
