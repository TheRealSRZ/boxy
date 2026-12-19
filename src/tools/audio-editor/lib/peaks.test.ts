import { describe, expect, it } from 'vitest'
import { makeClip } from './clip'
import { BASE_BLOCK, buildPeaks, peaksForView } from './peaks'

/** Repeatable pseudo-random numbers in -1..1 */
function noise(n: number, seed: number): Float32Array {
  const out = new Float32Array(n)
  let s = seed >>> 0
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    out[i] = (s / 2 ** 32) * 2 - 1
  }
  return out
}

/** Brute-force min/max with the same column rule as peaksForView */
function bruteForce(ch: Float32Array, start: number, spp: number, pixels: number): Float32Array {
  const out = new Float32Array(pixels * 2)
  for (let i = 0; i < pixels; i++) {
    let a = Math.floor(start + i * spp)
    let b = Math.floor(start + (i + 1) * spp)
    if (b <= a) b = a + 1
    if (b <= 0 || a >= ch.length) {
      out[i * 2] = NaN
      out[i * 2 + 1] = NaN
      continue
    }
    a = Math.max(0, a)
    b = Math.min(ch.length, b)
    let lo = Infinity
    let hi = -Infinity
    for (let k = a; k < b; k++) {
      lo = Math.min(lo, ch[k])
      hi = Math.max(hi, ch[k])
    }
    out[i * 2] = lo
    out[i * 2 + 1] = hi
  }
  return out
}

describe('buildPeaks', () => {
  it('builds levels 4x coarser down to a few thousand blocks', () => {
    const n = 3_000_000
    const clip = makeClip([noise(n, 1), noise(n, 2)], 48000)
    const p = buildPeaks(clip)
    expect(p.length).toBe(n)
    expect(p.channels).toBe(2)
    expect(p.levels[0].block).toBe(BASE_BLOCK)
    for (let i = 1; i < p.levels.length; i++)
      expect(p.levels[i].block).toBe(p.levels[i - 1].block * 4)
    const coarsest = p.levels.at(-1)!
    expect(coarsest.data[0].length / 2).toBeLessThanOrEqual(2048)
    expect(coarsest.data[0].length / 2).toBe(Math.ceil(n / coarsest.block))
  })

  it('reuses the levels of a channel shared by the next clip', () => {
    const a = noise(10000, 3)
    const b = noise(10000, 4)
    const first = buildPeaks(makeClip([a, b], 44100))
    const second = buildPeaks(makeClip([a, noise(10000, 5)], 44100))
    expect(second.levels[0].data[0]).toBe(first.levels[0].data[0])
    expect(second.levels[0].data[1]).not.toBe(first.levels[0].data[1])
  })

  it('copes with tiny and empty clips', () => {
    const tiny = makeClip([new Float32Array([0.5, -0.25, 0.1])], 8000)
    const p = buildPeaks(tiny)
    expect(Array.from(p.levels[0].data[0])).toEqual([-0.25, 0.5])
    expect(Array.from(peaksForView(tiny, p, 0, 0, 1, 4))).toEqual([
      0.5,
      0.5,
      -0.25,
      -0.25,
      0.10000000149011612,
      0.10000000149011612,
      NaN,
      NaN,
    ])
    const empty = makeClip([new Float32Array(0)], 8000)
    const pe = buildPeaks(empty)
    expect(Array.from(peaksForView(empty, pe, 0, 0, 10, 2))).toEqual([NaN, NaN, NaN, NaN])
  })
})

describe('peaksForView', () => {
  const n = 1_234_567
  const ch = noise(n, 42)
  // Make some spikes so the extremes are in awkward places
  ch[777] = 3
  ch[300_001] = -3
  ch[n - 1] = 2.5
  const clip = makeClip([ch, noise(n, 7)], 44100)
  const peaks = buildPeaks(clip)

  const cases: [string, number, number, number][] = [
    ['whole clip in 800 columns', 0, n / 800, 800],
    ['whole clip in 3 columns', 0, n / 3, 3],
    ['odd zoom, odd start', 12_345.6, 1234.567, 500],
    ['exactly one base block per column', 256 * 10, 256, 300],
    ['just under one block', 999, 255.9, 400],
    ['between levels', 50_000, 3000, 300],
    ['zoomed in past the finest level', 1000.3, 17.3, 600],
    ['one sample per column', 300_000, 1, 50],
    ['several columns per sample', 776.5, 0.125, 40],
    ['running off both ends', -5000, 2000, 700],
    ['coarser than the coarsest level', 0, 2_000_000, 2],
  ]
  for (const [name, start, spp, px] of cases)
    it(`matches brute force: ${name}`, () => {
      for (const c of [0, 1]) {
        const got = peaksForView(clip, peaks, c, start, spp, px)
        const want = bruteForce(clip.channels[c], start, spp, px)
        expect(got).toEqual(want)
      }
    })

  it('finds the spikes', () => {
    const v = peaksForView(clip, peaks, 0, 0, n, 1)
    expect(v[0]).toBe(-3)
    expect(v[1]).toBe(3)
  })

  it('is fast on long clips', () => {
    const big = makeClip([noise(48000 * 60 * 5, 9)], 48000)
    const t0 = performance.now()
    const p = buildPeaks(big)
    const built = performance.now() - t0
    const t1 = performance.now()
    for (let k = 0; k < 20; k++) peaksForView(big, p, 0, k * 1000.5, 7000.3, 2000)
    const viewed = (performance.now() - t1) / 20
    // 14.4M samples: generous limits so a slow CI machine still passes
    expect(built).toBeLessThan(1000)
    expect(viewed).toBeLessThan(30)
  })
})
