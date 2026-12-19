/**
 * Second-order filters (biquads) from Robert Bristow-Johnson's Audio EQ
 * Cookbook, run with double-precision state. Pure functions.
 */

/** Coefficients, already divided by a0 */
export interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

export type BiquadKind = 'lowshelf' | 'highshelf' | 'peaking' | 'lowpass' | 'highpass'

/**
 * Cookbook coefficients. `q` is the Q (shelves use the slope S = 1 form,
 * so q is ignored for them). `freq` is kept under 0.49 × the sample rate.
 */
export function biquad(kind: BiquadKind, rate: number, freq: number, q = Math.SQRT1_2, db = 0) {
  const f = Math.min(Math.max(freq, 1), rate * 0.49)
  const w0 = (2 * Math.PI * f) / rate
  const cos = Math.cos(w0)
  const sin = Math.sin(w0)
  const A = Math.pow(10, db / 40)
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number
  if (kind === 'lowshelf' || kind === 'highshelf') {
    // Shelf slope S = 1: alpha = sin/2 * sqrt((A + 1/A)(1/S - 1) + 2)
    const alpha = (sin / 2) * Math.SQRT2
    const k = 2 * Math.sqrt(A) * alpha
    if (kind === 'lowshelf') {
      b0 = A * (A + 1 - (A - 1) * cos + k)
      b1 = 2 * A * (A - 1 - (A + 1) * cos)
      b2 = A * (A + 1 - (A - 1) * cos - k)
      a0 = A + 1 + (A - 1) * cos + k
      a1 = -2 * (A - 1 + (A + 1) * cos)
      a2 = A + 1 + (A - 1) * cos - k
    } else {
      b0 = A * (A + 1 + (A - 1) * cos + k)
      b1 = -2 * A * (A - 1 + (A + 1) * cos)
      b2 = A * (A + 1 + (A - 1) * cos - k)
      a0 = A + 1 - (A - 1) * cos + k
      a1 = 2 * (A - 1 - (A + 1) * cos)
      a2 = A + 1 - (A - 1) * cos - k
    }
  } else {
    const alpha = sin / (2 * q)
    if (kind === 'peaking') {
      b0 = 1 + alpha * A
      b1 = -2 * cos
      b2 = 1 - alpha * A
      a0 = 1 + alpha / A
      a1 = -2 * cos
      a2 = 1 - alpha / A
    } else if (kind === 'lowpass') {
      b0 = (1 - cos) / 2
      b1 = 1 - cos
      b2 = (1 - cos) / 2
      a0 = 1 + alpha
      a1 = -2 * cos
      a2 = 1 - alpha
    } else {
      b0 = (1 + cos) / 2
      b1 = -(1 + cos)
      b2 = (1 + cos) / 2
      a0 = 1 + alpha
      a1 = -2 * cos
      a2 = 1 - alpha
    }
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
}

/** Q values of the two stages of a 4th-order Butterworth filter */
export const BUTTERWORTH_4 = [0.5411961001461971, 1.3065629648763766]

/**
 * Filter data[from..to) in place (transposed direct form II). `state`
 * holds the two state values between calls, so a long run can be done in
 * pieces (a warm-up first, then the real thing).
 */
export function runBiquad(
  f: Biquad,
  data: Float32Array,
  from: number,
  to: number,
  state: Float64Array,
): void {
  const { b0, b1, b2, a1, a2 } = f
  let z1 = state[0]
  let z2 = state[1]
  for (let i = from; i < to; i++) {
    const x = data[i]
    const y = b0 * x + z1
    z1 = b1 * x - a1 * y + z2
    z2 = b2 * x - a2 * y
    data[i] = y
  }
  // Flush values too small to matter, so silence after sound stays fast
  state[0] = Math.abs(z1) < 1e-30 ? 0 : z1
  state[1] = Math.abs(z2) < 1e-30 ? 0 : z2
}

/**
 * runBiquad on two channels at once. The two filters don't depend on each
 * other, so the processor can work on both together: nearly twice as fast
 * for stereo.
 */
export function runBiquad2(
  f: Biquad,
  left: Float32Array,
  right: Float32Array,
  from: number,
  to: number,
  stateL: Float64Array,
  stateR: Float64Array,
): void {
  const { b0, b1, b2, a1, a2 } = f
  let l1 = stateL[0]
  let l2 = stateL[1]
  let r1 = stateR[0]
  let r2 = stateR[1]
  for (let i = from; i < to; i++) {
    const xl = left[i]
    const xr = right[i]
    const yl = b0 * xl + l1
    const yr = b0 * xr + r1
    l1 = b1 * xl - a1 * yl + l2
    r1 = b1 * xr - a1 * yr + r2
    l2 = b2 * xl - a2 * yl
    r2 = b2 * xr - a2 * yr
    left[i] = yl
    right[i] = yr
  }
  stateL[0] = Math.abs(l1) < 1e-30 ? 0 : l1
  stateL[1] = Math.abs(l2) < 1e-30 ? 0 : l2
  stateR[0] = Math.abs(r1) < 1e-30 ? 0 : r1
  stateR[1] = Math.abs(r2) < 1e-30 ? 0 : r2
}

/** Gain in dB of a biquad at `freq` Hz (for tests) */
export function biquadResponseDb(f: Biquad, rate: number, freq: number): number {
  const w = (2 * Math.PI * freq) / rate
  const cr = Math.cos(w)
  const ci = -Math.sin(w)
  const c2r = Math.cos(2 * w)
  const c2i = -Math.sin(2 * w)
  const nr = f.b0 + f.b1 * cr + f.b2 * c2r
  const ni = f.b1 * ci + f.b2 * c2i
  const dr = 1 + f.a1 * cr + f.a2 * c2r
  const di = f.a1 * ci + f.a2 * c2i
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di))
}
