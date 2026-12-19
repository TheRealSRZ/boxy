/**
 * True peak: the loudest point of the smooth waveform the samples stand
 * for, which can sit between two samples and be higher than both. Found by
 * 4x oversampling with a polyphase windowed-sinc interpolator, as
 * ITU-R BS.1770-4 Annex 2 describes. Pure functions.
 */

/** Taps per phase (the filter is 4 × TAPS long, like the 48-tap filter in BS.1770) */
const TAPS = 12
const HALF = TAPS / 2
/** Kaiser window shape */
const BETA = 5

function besselI0(x: number): number {
  let sum = 1
  let term = 1
  for (let k = 1; k < 50; k++) {
    term *= (x / (2 * k)) * (x / (2 * k))
    sum += term
    if (term < sum * 1e-17) break
  }
  return sum
}

/**
 * Coefficients for the three in-between points i + 1/4, i + 2/4, i + 3/4.
 * PHASES[p - 1][m] multiplies x[i - HALF + 1 + m]. (The fourth phase is
 * the sample itself.) Each phase is scaled to a DC gain of exactly 1.
 */
const PHASES: Float64Array[] = [1, 2, 3].map((p) => {
  const coef = new Float64Array(TAPS)
  let sum = 0
  for (let m = 0; m < TAPS; m++) {
    const d = p / 4 + HALF - 1 - m // distance from the point to the tap
    const sinc = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d)
    const r = d / HALF
    const w = r * r < 1 ? besselI0(BETA * Math.sqrt(1 - r * r)) / besselI0(BETA) : 0
    coef[m] = sinc * w
    sum += coef[m]
  }
  for (let m = 0; m < TAPS; m++) coef[m] /= sum
  return coef
})

/**
 * Most an in-between point can exceed its neighbourhood's sample peak by
 * (the largest sum of absolute coefficients). Used to skip parts that
 * can't hold the true peak.
 */
export const INTERP_GAIN = Math.max(...PHASES.map((c) => c.reduce((s, v) => s + Math.abs(v), 0)))

/** How far (in samples) the interpolator reaches either side of a point */
export const INTERP_REACH = HALF

const P1 = PHASES[0]
const P2 = PHASES[1]
const P3 = PHASES[2]

/**
 * Highest absolute value of the three in-between points from x[i] to
 * x[i + 1]. Samples outside the array count as 0.
 */
export function interPeak(x: Float32Array, i: number): number {
  const base = i - HALF + 1
  let y1 = 0
  let y2 = 0
  let y3 = 0
  for (let m = 0; m < TAPS; m++) {
    const j = base + m
    if (j < 0 || j >= x.length) continue
    const v = x[j]
    y1 += P1[m] * v
    y2 += P2[m] * v
    y3 += P3[m] * v
  }
  return Math.max(Math.abs(y1), Math.abs(y2), Math.abs(y3))
}

/*
 * The fast version below leans on the filters' symmetry: phase 3 is phase
 * 1 backwards and phase 2 is its own mirror image. With s = x[m] + x[11-m]
 * and d = x[m] - x[11-m], phase 1 is E + O and phase 3 is E - O, where E
 * weighs the s values and O the d values; phase 2 weighs the s values.
 * That's 18 multiplications per point instead of 36.
 */
const EVEN = Array.from({ length: HALF }, (_, m) => (P1[m] + P1[TAPS - 1 - m]) / 2)
const ODD = Array.from({ length: HALF }, (_, m) => (P1[m] - P1[TAPS - 1 - m]) / 2)
const MID = Array.from({ length: HALF }, (_, m) => P2[m])

/**
 * out[i - from] = interPeak(x, i) for every i in [from, to), in one sweep
 * with the 12 samples it needs held in local variables.
 */
export function interPeaks(x: Float32Array, from: number, to: number, out: Float32Array): void {
  const n = x.length
  const at = (j: number) => (j >= 0 && j < n ? x[j] : 0)
  const [e0, e1, e2, e3, e4, e5] = EVEN
  const [o0, o1, o2, o3, o4, o5] = ODD
  const [m0, m1, m2, m3, m4, m5] = MID
  // The window is x[i - 5] .. x[i + 6]
  let x0 = at(from - 5)
  let x1 = at(from - 4)
  let x2 = at(from - 3)
  let x3 = at(from - 2)
  let x4 = at(from - 1)
  let x5 = at(from)
  let x6 = at(from + 1)
  let x7 = at(from + 2)
  let x8 = at(from + 3)
  let x9 = at(from + 4)
  let x10 = at(from + 5)
  for (let i = from; i < to; i++) {
    const j = i + 6
    const x11 = j < n ? x[j] : 0
    const s0 = x0 + x11
    const s1 = x1 + x10
    const s2 = x2 + x9
    const s3 = x3 + x8
    const s4 = x4 + x7
    const s5 = x5 + x6
    const E = e0 * s0 + e1 * s1 + e2 * s2 + e3 * s3 + e4 * s4 + e5 * s5
    const O =
      o0 * (x0 - x11) +
      o1 * (x1 - x10) +
      o2 * (x2 - x9) +
      o3 * (x3 - x8) +
      o4 * (x4 - x7) +
      o5 * (x5 - x6)
    const M = m0 * s0 + m1 * s1 + m2 * s2 + m3 * s3 + m4 * s4 + m5 * s5
    out[i - from] = Math.max(Math.abs(E + O), Math.abs(E - O), Math.abs(M))
    x0 = x1
    x1 = x2
    x2 = x3
    x3 = x4
    x4 = x5
    x5 = x6
    x6 = x7
    x7 = x8
    x8 = x9
    x9 = x10
    x10 = x11
  }
}

const CHUNK = 64

/**
 * Linear true peak of channels[..][start..end): the sample peak or the
 * highest in-between point, whichever is higher. Neighbouring samples just
 * outside the span are used to shape the waveform (as it will play).
 * Chunks whose neighbourhood can't beat the best so far are skipped, which
 * keeps this quick on long clips without changing the answer.
 */
export function truePeakLevel(
  channels: readonly Float32Array[],
  start: number,
  end: number,
): number {
  if (end <= start) return 0
  const chunks = Math.ceil((end - start) / CHUNK)
  const chunkMax = new Float32Array(chunks)
  const points = new Float32Array(CHUNK)
  let best = 0
  for (const x of channels) {
    // Pass 1: sample peak of each chunk
    for (let k = 0; k < chunks; k++) {
      const a = start + k * CHUNK
      const b = Math.min(end, a + CHUNK)
      let m = 0
      for (let i = a; i < b; i++) {
        const v = Math.abs(x[i])
        if (v > m) m = v
      }
      chunkMax[k] = m
      if (m > best) best = m
    }
    // Pass 2: in-between points where they could matter. A chunk's
    // in-between points only depend on samples within INTERP_REACH, so
    // the chunk and its neighbours bound them.
    for (let k = 0; k < chunks; k++) {
      let near = chunkMax[k]
      if (k > 0 && chunkMax[k - 1] > near) near = chunkMax[k - 1]
      if (k + 1 < chunks && chunkMax[k + 1] > near) near = chunkMax[k + 1]
      // Edge chunks also lean on samples outside the span: look at them
      if (k === 0 || k === chunks - 1) near = Infinity
      if (near * INTERP_GAIN <= best) continue
      const a = start + k * CHUNK
      // The last point of the span looks towards the sample after it only
      // if there is one inside the span
      const b = Math.min(end - 1, a + CHUNK)
      if (b <= a) continue
      interPeaks(x, a, b, points)
      for (let i = 0; i < b - a; i++) best = Math.max(best, points[i])
    }
  }
  return best
}
