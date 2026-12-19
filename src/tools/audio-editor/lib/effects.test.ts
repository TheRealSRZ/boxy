import { describe, expect, it } from 'vitest'
import { AudioEditError, makeClip } from './clip'
import type { Clip } from './clip'
import {
  applyGain,
  balance,
  fade,
  fadeEnds,
  fadeGain,
  invert,
  keepChannel,
  nearestZeroCrossing,
  normalizePeak,
  peakDb,
  removeDc,
  reverse,
  silenceSpan,
  swapChannels,
  toMono,
  toStereo,
} from './effects'
import type { FadeCurve } from './effects'

const ones = (n: number, channels = 2, rate = 1000): Clip =>
  makeClip(
    Array.from({ length: channels }, () => new Float32Array(n).fill(1)),
    rate,
  )

const sine = (n: number, freq: number, rate: number, amp = 1) => {
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate)
  return x
}

const CURVES: FadeCurve[] = ['linear', 'exponential', 'logarithmic', 's-curve']

describe('applyGain', () => {
  it('changes only the span, and leaves overs for the exporter', () => {
    const c = ones(10)
    const out = applyGain(c, { start: 2, end: 5 }, 6)
    expect(out.channels[0][1]).toBe(1)
    expect(out.channels[0][2]).toBeCloseTo(1.995, 3)
    expect(out.channels[1][4]).toBeCloseTo(1.995, 3)
    expect(out.channels[0][5]).toBe(1)
    // Input untouched
    expect(c.channels[0][2]).toBe(1)
  })

  it('does the whole clip for a null span', () => {
    const out = applyGain(ones(4), null, -6)
    expect(out.channels[1][3]).toBeCloseTo(0.501, 3)
  })
})

describe('fade curves', () => {
  it('run from 0 to 1 and rise steadily', () => {
    for (const curve of CURVES) {
      expect(fadeGain(curve, 0)).toBeCloseTo(0, 12)
      expect(fadeGain(curve, 1)).toBeCloseTo(1, 12)
      let last = -1
      for (let t = 0; t <= 1; t += 0.01) {
        const g = fadeGain(curve, t)
        expect(g).toBeGreaterThanOrEqual(last)
        last = g
      }
    }
  })

  it('have their own shapes at the half-way point', () => {
    expect(fadeGain('linear', 0.5)).toBeCloseTo(0.5)
    expect(fadeGain('s-curve', 0.5)).toBeCloseTo(0.5)
    // Exponential: -30 dB half-way (slow start); logarithmic: fast start
    expect(fadeGain('exponential', 0.5)).toBeCloseTo((0.0316 - 0.001) / 0.999, 3)
    expect(fadeGain('logarithmic', 0.5)).toBeGreaterThan(0.7)
  })
})

describe('fade', () => {
  it('fades in from exact silence and out to exact silence', () => {
    for (const curve of CURVES) {
      const fin = fade(ones(100), { start: 10, end: 60 }, 'in', curve)
      expect(fin.channels[0][9]).toBe(1)
      expect(fin.channels[0][10]).toBe(0)
      expect(fin.channels[1][59]).toBeGreaterThan(0.85)
      expect(fin.channels[0][60]).toBe(1)
      const fout = fade(ones(100), null, 'out', curve)
      expect(fout.channels[0][0]).toBeGreaterThan(0.85)
      expect(fout.channels[1][99]).toBe(0)
    }
  })

  it('a fade-out mirrors the fade-in', () => {
    const fin = fade(ones(50, 1), null, 'in', 's-curve').channels[0]
    const fout = fade(ones(50, 1), null, 'out', 's-curve').channels[0]
    for (let i = 0; i < 50; i++) expect(fout[i]).toBeCloseTo(fin[49 - i], 6)
  })

  it('stays accurate on long fades', () => {
    const n = 200_000
    const out = fade(ones(n, 1, 48000), null, 'in', 'exponential').channels[0]
    for (const i of [0, 1000, 77_777, 150_001, n - 1]) {
      expect(out[i]).toBeCloseTo(fadeGain('exponential', i / n), 5)
    }
  })
})

describe('fadeEnds', () => {
  it('fades both ends of the span', () => {
    const out = fadeEnds(ones(1000), null, 0.1, 0.2, 'linear').channels[0]
    expect(out[0]).toBe(0)
    expect(out[50]).toBeCloseTo(0.5)
    expect(out[100]).toBe(1)
    expect(out[799]).toBe(1)
    expect(out[900]).toBeCloseTo(0.5, 1)
    expect(out[999]).toBe(0)
  })

  it('shortens both fades in proportion when they would overlap', () => {
    // 0.3 s in + 0.9 s out over a 0.4 s span: 100 + 300 samples
    const out = fadeEnds(ones(400, 1), null, 0.3, 0.9, 'linear').channels[0]
    expect(out[0]).toBe(0)
    expect(out[99]).toBeCloseTo(0.99)
    expect(out[100]).toBeCloseTo(1)
    expect(out[399]).toBe(0)
  })
})

describe('silenceSpan, reverse, invert', () => {
  it('silences the span only', () => {
    const out = silenceSpan(ones(10), { start: 3, end: 6 })
    expect(Array.from(out.channels[0])).toEqual([1, 1, 1, 0, 0, 0, 1, 1, 1, 1])
  })

  it('reverses the span only', () => {
    const c = makeClip([Float32Array.from([1, 2, 3, 4, 5])], 1000)
    expect(Array.from(reverse(c, { start: 1, end: 4 }).channels[0])).toEqual([1, 4, 3, 2, 5])
    expect(Array.from(c.channels[0])).toEqual([1, 2, 3, 4, 5])
  })

  it('inverts', () => {
    const c = makeClip([Float32Array.from([0.5, -0.25])], 1000)
    expect(Array.from(invert(c, null).channels[0])).toEqual([-0.5, 0.25])
  })
})

describe('peaks', () => {
  it('measures the peak in dBFS', () => {
    const c = makeClip([Float32Array.from([0.1, -0.5]), Float32Array.from([0.25, 0])], 1000)
    expect(peakDb(c, null)).toBeCloseTo(-6.02, 2)
    expect(peakDb(c, { start: 0, end: 1 })).toBeCloseTo(-12.04, 2)
    expect(peakDb(makeClip([new Float32Array(5)], 1000), null)).toBe(-Infinity)
  })

  it('normalizes the loudest sample to the target', () => {
    const c = makeClip([Float32Array.from([0.1, -0.5, 0.2])], 1000)
    const out = normalizePeak(c, null, -1)
    expect(peakDb(out, null)).toBeCloseTo(-1, 5)
    expect(out.channels[0][0] / out.channels[0][2]).toBeCloseTo(0.5, 6)
  })

  it('leaves silence unchanged', () => {
    const c = makeClip([new Float32Array(5)], 1000)
    expect(normalizePeak(c, null, -1)).toBe(c)
  })
})

describe('removeDc', () => {
  it('takes the average off each channel', () => {
    const x = sine(1000, 10, 1000, 0.5)
    const y = new Float32Array(1000)
    for (let i = 0; i < 1000; i++) y[i] = x[i] + 0.2
    const out = removeDc(makeClip([y, x], 1000), null)
    let sum = 0
    for (const v of out.channels[0]) sum += v
    expect(Math.abs(sum / 1000)).toBeLessThan(1e-6)
    expect(out.channels[0][25]).toBeCloseTo(0.5, 5)
  })
})

describe('channels', () => {
  const l = Float32Array.from([1, 0.5])
  const r = Float32Array.from([0, -0.5])
  const stereo = makeClip([l, r], 1000)

  it('balance: 0 unchanged, ±1 one side silent (constant power)', () => {
    expect(balance(stereo, null, 0)).toBe(stereo)
    const left = balance(stereo, null, -1)
    expect(left.channels[0][0]).toBeCloseTo(Math.SQRT2)
    expect(left.channels[1][1]).toBeCloseTo(0)
    const half = balance(stereo, null, 0.5)
    const gl = half.channels[0][0]
    const gr = half.channels[1][1] / -0.5
    expect(gl * gl + gr * gr).toBeCloseTo(2, 5)
    const mono = makeClip([l], 1000)
    expect(balance(mono, null, 1)).toBe(mono)
  })

  it('toMono averages, toStereo copies', () => {
    expect(Array.from(toMono(stereo).channels[0])).toEqual([0.5, 0])
    const st = toStereo(makeClip([l], 1000))
    expect(st.channels.length).toBe(2)
    expect(Array.from(st.channels[1])).toEqual([1, 0.5])
    expect(toStereo(stereo).channels.length).toBe(2)
  })

  it('swaps, keeps one channel', () => {
    const sw = swapChannels(stereo)
    expect(sw.channels[0]).toBe(r)
    expect(sw.channels[1]).toBe(l)
    expect(keepChannel(stereo, 1).channels).toEqual([r])
    expect(() => keepChannel(stereo, 2)).toThrow(AudioEditError)
  })
})

describe('nearestZeroCrossing', () => {
  it('finds the nearest sign change on channel 0', () => {
    // 100 Hz at 1000 Hz: crosses at 0, 5, 10, 15…
    const x = new Float32Array(50)
    for (let i = 0; i < 50; i++) x[i] = Math.sin((2 * Math.PI * (i + 0.3)) / 10)
    const c = makeClip([x], 1000)
    // Sign changes after samples 4 → 5 and 9 → 10
    expect(nearestZeroCrossing(c, 6, 3)).toBe(5)
    expect(nearestZeroCrossing(c, 9, 3)).toBe(10)
  })

  it('returns the index itself when nothing crosses in reach', () => {
    const c = ones(100, 1)
    expect(nearestZeroCrossing(c, 40, 10)).toBe(40)
  })

  it('counts exact zeros', () => {
    const c = makeClip([Float32Array.from([1, 1, 0, 1, 1])], 1000)
    expect(nearestZeroCrossing(c, 4, 2)).toBe(2)
  })
})

describe('speed', () => {
  it('fades and gains 10 s of stereo quickly', () => {
    const c = makeClip([sine(480_000, 440, 48000), sine(480_000, 550, 48000)], 48000)
    const t0 = performance.now()
    fade(c, null, 'out', 'exponential')
    applyGain(c, null, -3)
    expect(performance.now() - t0).toBeLessThan(500)
  })
})
