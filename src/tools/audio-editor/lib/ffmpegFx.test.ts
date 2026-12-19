import { describe, expect, it } from 'vitest'
import { makeClip } from './clip'
import {
  atempoChain,
  denoiseFilter,
  filterLatency,
  filterSpeed,
  noiseProfile,
  timePitchFilter,
} from './ffmpegFx'

/** The atempo factors in a filter */
function tempos(filter: string): number[] {
  return [...filter.matchAll(/atempo=([\d.]+)/g)].map((m) => Number(m[1]))
}

describe('atempoChain', () => {
  it('keeps every stage between 0.5 and 2', () => {
    for (const f of [0.125, 0.25, 0.3, 0.5, 0.75, 1.5, 2, 3, 4, 8]) {
      const stages = atempoChain(f).map((s) => Number(s.split('=')[1]))
      for (const s of stages) {
        expect(s).toBeGreaterThanOrEqual(0.5)
        expect(s).toBeLessThanOrEqual(2)
      }
      expect(stages.reduce((a, b) => a * b, 1)).toBeCloseTo(f, 5)
    }
  })

  it('uses as few stages as it can', () => {
    expect(atempoChain(1)).toEqual([])
    expect(atempoChain(1.5)).toEqual(['atempo=1.5'])
    expect(atempoChain(2)).toEqual(['atempo=2'])
    expect(atempoChain(4)).toEqual(['atempo=2', 'atempo=2'])
    expect(atempoChain(0.25)).toEqual(['atempo=0.5', 'atempo=0.5'])
    expect(atempoChain(3)).toEqual(['atempo=2', 'atempo=1.5'])
  })
})

describe('timePitchFilter', () => {
  it('is null when nothing changes', () => {
    expect(timePitchFilter({ tempo: 1, semitones: 0 }, 44100)).toBeNull()
  })

  it('changes tempo with atempo only', () => {
    expect(timePitchFilter({ tempo: 1.25, semitones: 0 }, 44100)).toBe('atempo=1.25')
    expect(timePitchFilter({ tempo: 0.25, semitones: 0 }, 44100)).toBe('atempo=0.5,atempo=0.5')
  })

  it('clamps tempo and semitones to their ranges', () => {
    expect(timePitchFilter({ tempo: 10, semitones: 0 }, 48000)).toBe('atempo=2,atempo=2')
    expect(timePitchFilter({ tempo: 0.01, semitones: 0 }, 48000)).toBe('atempo=0.5,atempo=0.5')
    expect(timePitchFilter({ tempo: Number.NaN, semitones: 0 }, 48000)).toBeNull()
    expect(timePitchFilter({ tempo: 1, semitones: 30 }, 48000)).toBe(
      timePitchFilter({ tempo: 1, semitones: 12 }, 48000),
    )
  })

  it('shifts pitch keeping the length: speed of the whole chain is 1', () => {
    for (const semitones of [-12, -7, -1, 1, 3.5, 12]) {
      const f = timePitchFilter({ tempo: 1, semitones }, 44100)!
      const rate = Math.round(44100 * 2 ** (semitones / 12))
      expect(f.startsWith(`asetrate=${rate},aresample=44100`)).toBe(true)
      expect(filterSpeed(f, 44100)).toBeCloseTo(1, 5)
      for (const t of tempos(f)) {
        expect(t).toBeGreaterThanOrEqual(0.5)
        expect(t).toBeLessThanOrEqual(2)
      }
    }
    // An octave up is exactly double speed, undone by one atempo=0.5
    expect(timePitchFilter({ tempo: 1, semitones: 12 }, 44100)).toBe(
      'asetrate=88200,aresample=44100,atempo=0.5',
    )
  })

  it('merges tempo and pitch into one atempo chain', () => {
    const f = timePitchFilter({ tempo: 2, semitones: 12 }, 48000)!
    // Double speed and an octave up: asetrate alone does both
    expect(f).toBe('asetrate=96000,aresample=48000')
    const g = timePitchFilter({ tempo: 0.25, semitones: 12 }, 48000)!
    expect(tempos(g).reduce((a, b) => a * b, 1)).toBeCloseTo(0.125, 6)
    expect(filterSpeed(g, 48000)).toBeCloseTo(0.25, 6)
    const h = timePitchFilter({ tempo: 4, semitones: -12 }, 48000)!
    expect(filterSpeed(h, 48000)).toBeCloseTo(4, 6)
    expect(tempos(h)).toEqual([2, 2, 2])
  })
})

describe('filterSpeed and filterLatency', () => {
  it('reads atempo and asetrate', () => {
    expect(filterSpeed('volume=2', 44100)).toBe(1)
    expect(filterSpeed('atempo=2,atempo=1.5', 44100)).toBe(3)
    expect(filterSpeed('asetrate=88200,aresample=44100', 44100)).toBe(2)
  })

  it('knows afftdn lags 2 × floor(rate / 80) samples', () => {
    expect(filterLatency('afftdn=nr=12', 44100)).toBe(1102)
    expect(filterLatency('afftdn', 48000)).toBe(1200)
    expect(filterLatency('afftdn', 22050)).toBe(550)
    expect(filterLatency('afftdn', 11025)).toBe(274)
    expect(filterLatency('atempo=2', 48000)).toBe(0)
  })
})

describe('denoiseFilter', () => {
  it('uses fixed settings without a measured floor', () => {
    expect(denoiseFilter(1)).toBe('afftdn=nr=12:nf=-50:tn=1')
    expect(denoiseFilter(2)).toBe('afftdn=nr=24:nf=-45:tn=1')
    expect(denoiseFilter(3)).toBe('afftdn=nr=40:nf=-40:tn=1')
  })

  it('sets the noise floor from the measured one, within afftdn limits', () => {
    expect(denoiseFilter(1, -60)).toBe('afftdn=nr=12:nf=-54')
    expect(denoiseFilter(2, -60)).toBe('afftdn=nr=24:nf=-54')
    expect(denoiseFilter(3, -60)).toBe('afftdn=nr=40:nf=-51')
    expect(denoiseFilter(3, -10)).toBe('afftdn=nr=40:nf=-25')
    expect(denoiseFilter(1, -120)).toBe('afftdn=nr=12:nf=-80')
    expect(denoiseFilter(2, Number.NaN)).toBe('afftdn=nr=24:nf=-45:tn=1')
  })
})

describe('noiseProfile', () => {
  it('finds the quiet part and the background level', () => {
    const rate = 8000
    const a = new Float32Array(rate * 4)
    let seed = 1
    for (let i = 0; i < a.length; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      const noise = (seed / 2147483648 - 0.5) * 0.002
      // Loud tone except from 2.5 s to 3.5 s
      const t = i / rate
      a[i] = noise + (t >= 2.5 && t < 3.5 ? 0 : 0.5 * Math.sin(i / 3))
    }
    const p = noiseProfile(makeClip([a, a], rate))
    expect(p.quietLength).toBe(4000)
    expect(p.quietStart / rate).toBeGreaterThanOrEqual(2.5)
    expect((p.quietStart + p.quietLength) / rate).toBeLessThanOrEqual(3.5)
    // Uniform noise of ±0.001 has an RMS of about -65 dB
    expect(p.floorDb).toBeGreaterThan(-70)
    expect(p.floorDb).toBeLessThan(-60)
  })

  it('copes with very short clips', () => {
    const p = noiseProfile(makeClip([new Float32Array(10)], 8000))
    expect(p.quietLength).toBe(10)
    expect(p.floorDb).toBeLessThan(-80)
  })
})
