import { describe, expect, it } from 'vitest'
import { AudioEditError, makeClip } from './clip'
import { biquadResponseDb } from './dsp-biquad'
import type { Biquad } from './dsp-biquad'
import { truePeakLevel } from './dsp-truepeak'
import {
  DEFAULT_COMPRESSOR,
  DEFAULT_ECHO,
  DEFAULT_GATE,
  FLAT_EQ,
  compress,
  echo,
  eqStages,
  equalize,
  float32AtMost,
  limit,
  limitPeaks,
  noiseGate,
} from './filters'

const RATE = 48000

const sine = (n: number, freq: number, amp = 1, rate = RATE) => {
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate)
  return x
}

function noise(n: number, amp: number, seed = 1) {
  const x = new Float32Array(n)
  let s = seed
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) >>> 0
    x[i] = amp * (s / 4294967296 - 0.5) * 2
  }
  return x
}

const peak = (x: Float32Array, a = 0, b = x.length) => {
  let m = 0
  for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i]))
  return m
}

const rms = (x: Float32Array, a = 0, b = x.length) => {
  let s = 0
  for (let i = a; i < b; i++) s += x[i] * x[i]
  return Math.sqrt(s / (b - a))
}

const db = (g: number) => 20 * Math.log10(g)

/** Response of a chain of biquads, dB */
const chainDb = (stages: Biquad[], f: number) =>
  stages.reduce((sum, s) => sum + biquadResponseDb(s, RATE, f), 0)

describe('EQ', () => {
  it('flat means no filters and no change', () => {
    expect(eqStages(RATE, FLAT_EQ)).toEqual([])
    const c = makeClip([sine(1000, 440)], RATE)
    expect(equalize(c, null, FLAT_EQ)).toBe(c)
  })

  it('shapes the bands where they belong', () => {
    const bass = eqStages(RATE, { ...FLAT_EQ, bass: 6 })
    expect(chainDb(bass, 20)).toBeCloseTo(6, 0)
    expect(Math.abs(chainDb(bass, 5000))).toBeLessThan(0.1)
    const mid = eqStages(RATE, { ...FLAT_EQ, mid: -6 })
    expect(chainDb(mid, 1000)).toBeCloseTo(-6, 5)
    expect(Math.abs(chainDb(mid, 50))).toBeLessThan(0.2)
    const treble = eqStages(RATE, { ...FLAT_EQ, treble: 6 })
    expect(chainDb(treble, 18000)).toBeCloseTo(6, 0)
    expect(Math.abs(chainDb(treble, 200))).toBeLessThan(0.1)
  })

  it('cuts are 4th-order Butterworth: -3 dB at the cutoff, 24 dB per octave', () => {
    const low = eqStages(RATE, { ...FLAT_EQ, lowCut: 100 })
    expect(low.length).toBe(2)
    expect(chainDb(low, 100)).toBeCloseTo(-3.01, 1)
    expect(chainDb(low, 25)).toBeLessThan(-46)
    expect(Math.abs(chainDb(low, 1000))).toBeLessThan(0.01)
    const high = eqStages(RATE, { ...FLAT_EQ, highCut: 5000 })
    expect(chainDb(high, 5000)).toBeCloseTo(-3.01, 1)
    expect(chainDb(high, 20000)).toBeLessThan(-46)
  })

  it('refuses a low cut above the high cut', () => {
    expect(() => eqStages(RATE, { ...FLAT_EQ, lowCut: 5000, highCut: 1000 })).toThrow(
      AudioEditError,
    )
  })

  it('boosts a tone in the band, and only inside the span', () => {
    const n = RATE
    const x = sine(n, 1000, 0.25)
    const out = equalize(makeClip([x], RATE), { start: 12000, end: 36000 }, { ...FLAT_EQ, mid: 6 })
    const y = out.channels[0]
    expect(db(rms(y, 20000, 30000) / rms(x, 20000, 30000))).toBeCloseTo(6, 1)
    expect(y[11999]).toBe(x[11999])
    expect(y[36000]).toBe(x[36000])
    // The span's edges blend in from the original, so there's no jump
    expect(Math.abs(y[12000] - x[12000])).toBeLessThan(0.01)
    expect(Math.abs(y[35999] - x[35999])).toBeLessThan(0.01)
  })

  it('removes rumble', () => {
    const x = sine(RATE, 20, 0.5)
    const y = equalize(makeClip([x], RATE), null, { ...FLAT_EQ, lowCut: 120 }).channels[0]
    expect(rms(y, 24000, 48000) / rms(x, 24000, 48000)).toBeLessThan(0.001)
  })
})

describe('compress', () => {
  it('leaves quiet sound alone (makeup 0)', () => {
    const x = sine(RATE, 440, 0.01) // -40 dBFS, threshold -18
    const out = compress(makeClip([x], RATE), null, { ...DEFAULT_COMPRESSOR, makeupDb: 0 })
    expect(Array.from(out.channels[0].subarray(0, 2000))).toEqual(Array.from(x.subarray(0, 2000)))
  })

  it('turns loud sound down by about the ratio', () => {
    // 0 dBFS, threshold -20, ratio 4: aim for about -15 dBFS peaks
    const x = sine(RATE, 440, 1)
    const o = { thresholdDb: -20, ratio: 4, attackMs: 5, releaseMs: 100, makeupDb: 0 }
    const y = compress(makeClip([x], RATE), null, o).channels[0]
    const p = db(peak(y, 24000, 48000))
    expect(p).toBeGreaterThan(-16.5)
    expect(p).toBeLessThan(-13.5)
  })

  it('automatic makeup brings the peak back', () => {
    const x = new Float32Array(RATE)
    x.set(sine(RATE / 2, 440, 0.9))
    x.set(sine(RATE / 2, 440, 0.05), RATE / 2)
    const y = compress(makeClip([x], RATE), null, DEFAULT_COMPRESSOR).channels[0]
    expect(peak(y)).toBeCloseTo(peak(x), 4)
    // The quiet half came up relative to the loud half
    expect(rms(y, 30000, 48000) / rms(y, 6000, 24000)).toBeGreaterThan(
      rms(x, 30000, 48000) / rms(x, 6000, 24000),
    )
  })
})

describe('limit', () => {
  it('never lets a sample past the ceiling', () => {
    const x = noise(RATE, 0.3, 5)
    for (let i = 500; i < RATE; i += 3001) x[i] = (i % 2 ? 1 : -1) * 1.8
    x[0] = 1.5 // a peak on the very first sample
    for (const ceiling of [-1, -3, -0.1, 0]) {
      const y = limit(makeClip([x, x.slice().reverse()], RATE), null, ceiling)
      const top = 10 ** (ceiling / 20)
      for (const ch of y.channels) expect(peak(ch)).toBeLessThanOrEqual(top)
    }
  })

  it('leaves sound far from any peak untouched, and glides around peaks', () => {
    const x = sine(RATE, 200, 0.5)
    x[24000] = 1.2
    const y = limit(makeClip([x], RATE), null, -1).channels[0]
    expect(y[10000]).toBe(x[10000])
    expect(y[47500]).toBe(x[47500])
    expect(Math.abs(y[24000])).toBeLessThanOrEqual(10 ** (-1 / 20))
    // The gain eases down over the look-ahead (5 ms = 240 samples), no step
    const g = (i: number) => y[i] / x[i]
    expect(g(24000 - 300)).toBeCloseTo(1, 6)
    expect(g(24000 - 120)).toBeGreaterThan(g(24000 - 10))
    expect(g(24000 - 120)).toBeLessThan(1)
  })

  it('only works inside the span', () => {
    const x = noise(RATE, 0.9, 2)
    const y = limit(makeClip([x], RATE), { start: 1000, end: 2000 }, -6).channels[0]
    expect(y[999]).toBe(x[999])
    expect(y[2000]).toBe(x[2000])
    expect(peak(y, 1000, 2000)).toBeLessThanOrEqual(10 ** (-6 / 20))
  })

  it('holds true peaks down too when asked', () => {
    // Quarter sample rate at 45°: true peaks 3 dB over the samples
    const x = new Float32Array(RATE)
    for (let i = 0; i < RATE; i++) x[i] = 0.9 * Math.sin((Math.PI / 2) * i + Math.PI / 4)
    const c = makeClip([x], RATE)
    const plain = limitPeaks(c, null, -3)
    const tp = limitPeaks(c, null, -3, { truePeak: true })
    const ceil = 10 ** (-3 / 20)
    expect(truePeakLevel(plain.channels, 1000, 47000)).toBeGreaterThan(ceil * 1.2)
    expect(truePeakLevel(tp.channels, 1000, 47000)).toBeLessThan(ceil * 1.01)
  })

  it('float32AtMost never rounds up', () => {
    for (const v of [0.891250938, 0.1, 1 / 3, 0.5]) {
      expect(float32AtMost(v)).toBeLessThanOrEqual(v)
      expect(Math.fround(float32AtMost(v))).toBe(float32AtMost(v))
    }
  })
})

describe('noiseGate', () => {
  it('turns quiet parts down and leaves loud ones alone', () => {
    const x = new Float32Array(RATE)
    x.set(sine(RATE / 2, 440, 0.5))
    x.set(noise(RATE / 2, 0.001), RATE / 2) // -60 dBFS hiss
    const y = noiseGate(makeClip([x], RATE), null, DEFAULT_GATE).channels[0]
    expect(Array.from(y.subarray(1000, 20000))).toEqual(Array.from(x.subarray(1000, 20000)))
    // Well after hold + release, the hiss is 40 dB down
    expect(db(rms(y, 40000, 48000) / rms(x, 40000, 48000))).toBeCloseTo(-40, 1)
  })

  it('opens before a sound starts (looks ahead by the attack time)', () => {
    const x = new Float32Array(RATE)
    x.set(sine(RATE / 2, 440, 0.5), RATE / 2)
    const o = { ...DEFAULT_GATE, reductionDb: -Infinity }
    const y = noiseGate(makeClip([x], RATE), null, o).channels[0]
    // Fully open from the first loud sample on
    expect(Array.from(y.subarray(RATE / 2, RATE / 2 + 500))).toEqual(
      Array.from(x.subarray(RATE / 2, RATE / 2 + 500)),
    )
  })
})

describe('echo', () => {
  it('repeats an impulse at the delay, each time quieter, and cuts at the span end', () => {
    const n = RATE
    const x = new Float32Array(n)
    x[100] = 1
    const o = { delayMs: 100, feedback: 0.5, mix: 0.4 }
    const y = echo(makeClip([x], RATE), { start: 0, end: 30000 }, o).channels[0]
    const d = 4800
    expect(y[100]).toBe(1)
    expect(y[100 + d]).toBeCloseTo(0.4, 6)
    expect(y[100 + 2 * d]).toBeCloseTo(0.2, 6)
    expect(y[100 + 3 * d]).toBeCloseTo(0.1, 6)
    // The 7th repeat would land past the span end: cut
    expect(y[100 + 7 * d]).toBe(0)
    expect(y.length).toBe(n)
  })

  it('does nothing when the mix is 0', () => {
    const c = makeClip([sine(1000, 440)], RATE)
    expect(echo(c, null, { ...DEFAULT_ECHO, mix: 0 })).toBe(c)
  })
})
