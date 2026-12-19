import { describe, expect, it } from 'vitest'
import { AudioEditError, makeClip } from './clip'
import { kWeighting, measureLoudness, normalizeLoudness } from './loudness'
import { interPeak, truePeakLevel } from './dsp-truepeak'

const sine = (n: number, freq: number, rate: number, amp = 1, phase = 0) => {
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate + phase)
  return x
}

/** Repeatable noise, roughly pink-ish (white through a gentle low-pass) */
function noise(n: number, amp: number, seed = 1) {
  const x = new Float32Array(n)
  let s = seed
  let lp = 0
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) >>> 0
    lp = 0.7 * lp + 0.3 * (s / 4294967296 - 0.5)
    x[i] = amp * lp * 6
  }
  return x
}

describe('K-weighting', () => {
  it('matches the BS.1770 coefficients at 48 kHz', () => {
    const [shelf, hp] = kWeighting(48000)
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 8)
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 8)
    expect(shelf.b2).toBeCloseTo(1.19839281085285, 8)
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 8)
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 8)
    expect(hp.a1).toBeCloseTo(-1.99004745483398, 8)
    expect(hp.a2).toBeCloseTo(0.99007225036621, 8)
  })
})

describe('measureLoudness', () => {
  for (const rate of [48000, 44100]) {
    it(`full-scale 997 Hz sine: one channel -3.01, both 0.0 LUFS (${rate} Hz)`, () => {
      const n = rate * 5
      const one = measureLoudness(makeClip([sine(n, 997, rate), new Float32Array(n)], rate), null)
      expect(one.integrated).toBeCloseTo(-3.01, 1)
      const both = measureLoudness(makeClip([sine(n, 997, rate), sine(n, 997, rate)], rate), null)
      expect(Math.abs(both.integrated)).toBeLessThan(0.1)
      expect(both.range).toBeLessThan(0.1)
    })
  }

  it('silence is -Infinity, and so is anything under 400 ms', () => {
    const silent = measureLoudness(makeClip([new Float32Array(48000)], 48000), null)
    expect(silent.integrated).toBe(-Infinity)
    expect(silent.truePeak).toBe(-Infinity)
    expect(silent.range).toBe(0)
    const short = measureLoudness(makeClip([sine(19000, 997, 48000)], 48000), null)
    expect(short.integrated).toBe(-Infinity)
  })

  it('gates out silence and quiet parts', () => {
    const rate = 48000
    const n = rate * 10
    const loud = sine(n, 997, rate, 0.1) // -20 LUFS on both channels
    const quiet = sine(n, 997, rate, 0.01) // -40 LUFS: under the relative gate
    const join = (a: Float32Array, b: Float32Array) => {
      const x = new Float32Array(a.length + b.length)
      x.set(a)
      x.set(b, a.length)
      return x
    }
    const withSilence = join(loud, new Float32Array(n))
    const a = measureLoudness(makeClip([withSilence, withSilence], rate), null)
    // Blocks across the join count a little, as the standard has it
    expect(Math.abs(a.integrated + 20)).toBeLessThan(0.1)
    const withQuiet = join(loud, quiet)
    const b = measureLoudness(makeClip([withQuiet, withQuiet], rate), null)
    expect(b.integrated).toBeGreaterThan(-20.2)
    expect(b.integrated).toBeLessThan(-19.8)
  })

  it('measures loudness range between the quiet and loud parts', () => {
    const rate = 48000
    const n = rate * 12
    const x = new Float32Array(2 * n)
    x.set(sine(n, 997, rate, 0.1))
    x.set(sine(n, 997, rate, 0.1 / Math.sqrt(10)), n) // 10 dB quieter
    const r = measureLoudness(makeClip([x, x], rate), null)
    expect(r.range).toBeGreaterThan(9.5)
    expect(r.range).toBeLessThan(10.5)
  })

  it('weights surround channels of 5.1 by 1.41 and ignores the LFE', () => {
    const rate = 48000
    const n = rate * 3
    const silent = () => new Float32Array(n)
    const tone = () => sine(n, 997, rate, 0.5)
    const front = measureLoudness(
      makeClip([tone(), silent(), silent(), silent(), silent(), silent()], rate),
      null,
    )
    const surround = measureLoudness(
      makeClip([silent(), silent(), silent(), silent(), tone(), silent()], rate),
      null,
    )
    const lfe = measureLoudness(
      makeClip([silent(), silent(), silent(), tone(), silent(), silent()], rate),
      null,
    )
    expect(surround.integrated - front.integrated).toBeCloseTo(10 * Math.log10(1.41), 2)
    expect(lfe.integrated).toBe(-Infinity)
  })

  it('finds a true peak between samples', () => {
    const rate = 48000
    // A quarter of the sample rate at 45°: samples sit at 0.354, the wave peaks at 0.5
    const x = sine(rate, rate / 4, rate, 0.5, Math.PI / 4)
    const c = makeClip([x], rate)
    const span = { start: 1000, end: 40000 }
    const r = measureLoudness(c, span)
    expect(r.truePeak).toBeGreaterThan(-6.2)
    expect(r.truePeak).toBeLessThan(-5.9)
    // While the sample peak is about 3 dB lower
    let peak = 0
    for (const v of x) peak = Math.max(peak, Math.abs(v))
    expect(20 * Math.log10(peak)).toBeCloseTo(-9.03, 1)
  })

  it('the quick true-peak search gives the same answer as checking every point', () => {
    const rate = 44100
    const x = noise(rate, 0.3, 7)
    x[12345] = 0.9
    x[12346] = 0.9
    const fast = truePeakLevel([x], 0, x.length)
    // Every sample and in-between point, the slow way
    let slow = 0
    for (let i = 0; i < x.length; i++) {
      slow = Math.max(slow, Math.abs(x[i]))
      if (i < x.length - 1) slow = Math.max(slow, interPeak(x, i))
    }
    expect(fast).toBeGreaterThan(0.9)
    expect(fast).toBeCloseTo(slow, 6)
  })
})

describe('normalizeLoudness', () => {
  it('reaches the target with a plain gain when peaks allow', () => {
    const rate = 48000
    const n = rate * 5
    const c = makeClip([sine(n, 997, rate, 0.1), sine(n, 997, rate, 0.1)], rate)
    const r = normalizeLoudness(c, null, -14, -1)
    expect(r.limited).toBe(false)
    expect(r.gainDb).toBeCloseTo(6, 1)
    expect(measureLoudness(r.clip, null).integrated).toBeCloseTo(-14, 1)
  })

  it('limits true peaks to the ceiling when the gain would push them over', () => {
    const rate = 48000
    const n = rate * 6
    const x = noise(n, 0.05, 3)
    const y = noise(n, 0.05, 4)
    // A few sharp peaks
    for (let i = 1000; i < n; i += 9000) x[i] = 0.6
    const c = makeClip([x, y], rate)
    const r = normalizeLoudness(c, null, -10, -1)
    expect(r.limited).toBe(true)
    const m = measureLoudness(r.clip, null)
    expect(m.truePeak).toBeLessThanOrEqual(-1 + 1e-6)
    expect(Math.abs(m.integrated + 10)).toBeLessThan(0.5)
  })

  it('changes only the span', () => {
    const rate = 48000
    const n = rate * 3
    const x = sine(n, 997, rate, 0.1)
    const c = makeClip([x], rate)
    const r = normalizeLoudness(c, { start: rate, end: 2 * rate }, -14)
    expect(r.clip.channels[0][100]).toBe(x[100])
    expect(r.clip.channels[0][2 * rate + 5]).toBe(x[2 * rate + 5])
    expect(Math.abs(r.clip.channels[0][rate + 12])).toBeGreaterThan(Math.abs(x[rate + 12]))
  })

  it('explains when there is nothing loud enough to measure', () => {
    const c = makeClip([new Float32Array(48000)], 48000)
    expect(() => normalizeLoudness(c, null, -14)).toThrow(AudioEditError)
  })
})
