import { describe, expect, it } from 'vitest'
import { AudioEditError, MAX_SAMPLES, clipLength, makeClip, mapPosition, mapSpan } from './clip'
import type { Clip, Marker } from './clip'
import {
  concatClips,
  duplicateSpan,
  insertClip,
  insertSilence,
  keepOnly,
  matchChannels,
  removeSpan,
  removeSpans,
  replaceSpan,
} from './edits'

/** A clip whose sample i is i (channel 0) and -i (channel 1), easy to follow */
function ramp(n: number, rate = 1000): Clip {
  const a = new Float32Array(n)
  const b = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    a[i] = i
    b[i] = -i
  }
  return makeClip([a, b], rate)
}

const markers = (...at: number[]): Marker[] => at.map((p, id) => ({ id, at: p, label: `m${id}` }))
const moved = (ms: Marker[], changes: Parameters<typeof mapPosition>[1]) =>
  ms.map((m) => mapPosition(m.at, changes))

describe('keepOnly', () => {
  it('keeps the span and moves markers with the sound', () => {
    const c = ramp(100)
    const { clip, changes } = keepOnly(c, { start: 20, end: 60 })
    expect(clipLength(clip)).toBe(40)
    expect(clip.channels[0][0]).toBe(20)
    expect(clip.channels[1][39]).toBe(-59)
    // Before → 0, inside → shifted, after → end of what's kept
    expect(moved(markers(5, 20, 30, 60, 90), changes)).toEqual([0, 0, 10, 40, 40])
  })

  it('does not touch the input', () => {
    const c = ramp(10)
    keepOnly(c, { start: 2, end: 5 })
    expect(Array.from(c.channels[0])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('refuses an empty span', () => {
    expect(() => keepOnly(ramp(10), { start: 4, end: 4 })).toThrow(AudioEditError)
  })
})

describe('removeSpan', () => {
  it('without a crossfade, splices the two sides together', () => {
    const { clip, changes } = removeSpan(ramp(100), { start: 30, end: 50 }, 0)
    expect(clipLength(clip)).toBe(80)
    expect(clip.channels[0][29]).toBe(29)
    expect(clip.channels[0][30]).toBe(50)
    expect(changes).toEqual([{ at: 30, removed: 20, inserted: 0 }])
    expect(moved(markers(10, 30, 40, 50, 99), changes)).toEqual([10, 30, 30, 30, 79])
  })

  it('keeps the length exact with a crossfade, and blends equal-power over the join', () => {
    const rate = 1000
    const n = 1000
    const c = makeClip([new Float32Array(n).fill(1)], rate)
    const { clip } = removeSpan(c, { start: 400, end: 600 }, 20)
    expect(clipLength(clip)).toBe(800)
    // Both sides are 1: equal-power gives cos + sin, at most √2 in the middle
    expect(clip.channels[0][380]).toBe(1)
    expect(clip.channels[0][400]).toBeCloseTo(Math.SQRT2, 2)
    expect(clip.channels[0][420]).toBe(1)
  })

  it('crossfades the sound before the cut into the sound after it', () => {
    // Left of the cut 1, the removed part 0, right of the cut -1
    const n = 300
    const x = new Float32Array(n)
    x.fill(1, 0, 100)
    x.fill(-1, 200)
    const { clip } = removeSpan(makeClip([x], 1000), { start: 100, end: 200 }, 10)
    const y = clip.channels[0]
    expect(y.length).toBe(200)
    // Fading out the left (1 → removed 0) while fading in the removed 0 → right (-1)
    expect(y[94]).toBe(1)
    expect(y[95]).toBeGreaterThan(0.9)
    expect(y[104]).toBeLessThan(-0.9)
    expect(y[105]).toBe(-1)
  })

  it('never crossfades longer than the sound on either side', () => {
    const c = makeClip([new Float32Array(100).fill(1)], 1000)
    // Only 3 samples are left before the cut
    const { clip } = removeSpan(c, { start: 3, end: 50 }, 50)
    expect(clipLength(clip)).toBe(53)
    expect(clip.channels[0][0]).toBeCloseTo(Math.cos(Math.PI / 24) + Math.sin(Math.PI / 24), 6)
    expect(clip.channels[0][6]).toBe(1)
  })

  it('removes at the very start and end without a fade', () => {
    const c = ramp(100)
    expect(removeSpan(c, { start: 0, end: 10 }).clip.channels[0][0]).toBe(10)
    const end = removeSpan(c, { start: 90, end: 100 }).clip
    expect(end.channels[0][89]).toBe(89)
  })

  it('refuses to remove everything', () => {
    expect(() => removeSpan(ramp(10), { start: 0, end: 10 })).toThrow(AudioEditError)
  })

  it('leaves the input alone and accepts reversed spans', () => {
    const c = ramp(50)
    const { clip } = removeSpan(c, { start: 30, end: 10 }, 0)
    expect(clipLength(clip)).toBe(30)
    expect(clipLength(c)).toBe(50)
  })
})

describe('removeSpans', () => {
  it('reports changes in order so markers follow', () => {
    const { clip, changes } = removeSpans(
      ramp(100),
      [
        { start: 60, end: 70 },
        { start: 10, end: 20 },
      ],
      0,
    )
    expect(clipLength(clip)).toBe(80)
    expect(changes).toEqual([
      { at: 10, removed: 10, inserted: 0 },
      { at: 50, removed: 10, inserted: 0 },
    ])
    expect(moved(markers(5, 15, 30, 65, 80), changes)).toEqual([5, 10, 20, 50, 60])
    // Every marker still points at the same sample value (or the cut)
    expect(clip.channels[0][20]).toBe(30)
    expect(clip.channels[0][60]).toBe(80)
  })

  it('merges overlapping spans', () => {
    const { clip } = removeSpans(
      ramp(100),
      [
        { start: 10, end: 30 },
        { start: 20, end: 40 },
      ],
      0,
    )
    expect(clipLength(clip)).toBe(70)
  })
})

describe('insertClip', () => {
  it('inserts and moves later markers along', () => {
    const c = ramp(100)
    const other = makeClip([new Float32Array(10).fill(7)], 1000)
    const { clip, changes } = insertClip(c, 40, other)
    expect(clipLength(clip)).toBe(110)
    expect(clip.channels[0][39]).toBe(39)
    expect(clip.channels[0][40]).toBe(7)
    // Mono is copied to both channels
    expect(clip.channels[1][49]).toBe(7)
    expect(clip.channels[0][50]).toBe(40)
    expect(moved(markers(10, 40, 41, 99), changes)).toEqual([10, 40, 51, 109])
  })

  it('refuses a different sample rate with a sentence', () => {
    const other = makeClip([new Float32Array(10)], 44100)
    expect(() => insertClip(ramp(10, 48000), 0, other)).toThrow(/sample rate/)
    expect(() => insertClip(ramp(10, 48000), 0, other)).toThrow(AudioEditError)
  })

  it('refuses to grow past MAX_SAMPLES', () => {
    // Fake channels of the right length without allocating them
    const huge = { channels: [{ length: MAX_SAMPLES / 2 } as Float32Array], sampleRate: 1000 }
    const fake = { channels: [{ length: MAX_SAMPLES / 2 + 1 } as Float32Array], sampleRate: 1000 }
    expect(() => insertClip(huge, 0, fake)).toThrow(/too long/)
  })
})

describe('insertSilence', () => {
  it('inserts zeros', () => {
    const { clip, changes } = insertSilence(ramp(100), 50, 0.02)
    expect(clipLength(clip)).toBe(120)
    expect(clip.channels[0][50]).toBe(0)
    expect(clip.channels[0][69]).toBe(0)
    expect(clip.channels[0][70]).toBe(50)
    expect(changes).toEqual([{ at: 50, removed: 0, inserted: 20 }])
  })

  it('does nothing for zero seconds', () => {
    const c = ramp(10)
    expect(insertSilence(c, 5, 0).clip).toBe(c)
  })
})

describe('duplicateSpan', () => {
  it('puts a copy straight after the span', () => {
    const { clip, changes } = duplicateSpan(ramp(100), { start: 10, end: 20 })
    expect(clipLength(clip)).toBe(110)
    expect(clip.channels[0][19]).toBe(19)
    expect(clip.channels[0][20]).toBe(10)
    expect(clip.channels[0][29]).toBe(19)
    expect(clip.channels[0][30]).toBe(20)
    expect(moved(markers(5, 15, 20, 50), changes)).toEqual([5, 15, 20, 60])
  })
})

describe('replaceSpan', () => {
  it('swaps in a longer replacement', () => {
    const rep = makeClip([new Float32Array(30).fill(5), new Float32Array(30).fill(-5)], 1000)
    const { clip, changes } = replaceSpan(ramp(100), { start: 40, end: 50 }, rep)
    expect(clipLength(clip)).toBe(120)
    expect(clip.channels[0][40]).toBe(5)
    expect(clip.channels[1][69]).toBe(-5)
    expect(clip.channels[0][70]).toBe(50)
    expect(moved(markers(10, 45, 50, 90), changes)).toEqual([10, 40, 70, 110])
    expect(mapSpan({ start: 40, end: 50 }, changes)).toEqual({ start: 40, end: 70 })
  })

  it('swaps in a shorter one', () => {
    const rep = makeClip([new Float32Array(4).fill(5)], 1000)
    const { clip, changes } = replaceSpan(ramp(100), { start: 40, end: 50 }, rep)
    expect(clipLength(clip)).toBe(94)
    expect(clip.channels[0][44]).toBe(50)
    expect(moved(markers(60), changes)).toEqual([54])
  })
})

describe('matchChannels', () => {
  const mono = makeClip([Float32Array.from([1, 2, 3])], 1000)
  const stereo = makeClip([Float32Array.from([1, 1]), Float32Array.from([3, -1])], 1000)

  it('copies mono to every channel (separate arrays)', () => {
    const out = matchChannels(mono, 2)
    expect(Array.from(out.channels[1])).toEqual([1, 2, 3])
    expect(out.channels[0]).not.toBe(out.channels[1])
  })

  it('averages down to mono', () => {
    expect(Array.from(matchChannels(stereo, 1).channels[0])).toEqual([2, 0])
  })

  it('keeps the first two of more channels', () => {
    const six = makeClip(
      Array.from({ length: 6 }, (_, i) => new Float32Array(2).fill(i)),
      1000,
    )
    const out = matchChannels(six, 2)
    expect(out.channels.map((c) => c[0])).toEqual([0, 1])
  })

  it('returns the clip itself when it already fits', () => {
    expect(matchChannels(stereo, 2)).toBe(stereo)
  })
})

describe('concatClips', () => {
  it('joins clips, channels following the first', () => {
    const a = ramp(3)
    const b = makeClip([Float32Array.from([9, 9])], 1000)
    const out = concatClips([a, b])
    expect(Array.from(out.channels[0])).toEqual([0, 1, 2, 9, 9])
    expect(Array.from(out.channels[1])).toEqual([-0, -1, -2, 9, 9])
  })

  it('refuses mixed sample rates', () => {
    expect(() => concatClips([ramp(3, 1000), ramp(3, 2000)])).toThrow(AudioEditError)
  })
})
