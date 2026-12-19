import { describe, expect, it } from 'vitest'
import { AudioEditError, clipLength, makeClip, mapPosition } from './clip'
import { findSilences, shortenPauses, trimSilenceEnds } from './silence'

const RATE = 1000 // 10 ms windows are 10 samples

/** Sound (a 0.5 square wave) and silence, laid out as [seconds, loud?] pieces */
function layout(...pieces: [number, boolean][]) {
  const total = pieces.reduce((s, [sec]) => s + Math.round(sec * RATE), 0)
  const x = new Float32Array(total)
  let at = 0
  for (const [sec, loud] of pieces) {
    const n = Math.round(sec * RATE)
    if (loud) for (let i = 0; i < n; i++) x[at + i] = i % 2 ? 0.5 : -0.5
    at += n
  }
  return x
}

const opts = { thresholdDb: -45, minSeconds: 0.5 }

describe('findSilences', () => {
  it('finds quiet stretches at least minSeconds long', () => {
    const x = layout([1, true], [0.8, false], [1, true], [0.3, false], [1, true], [0.6, false])
    expect(findSilences(makeClip([x], RATE), opts)).toEqual([
      { start: 1000, end: 1800 },
      { start: 4100, end: 4700 },
    ])
  })

  it('needs every channel to be quiet', () => {
    const a = layout([1, true], [1, false], [1, true])
    const b = layout([1, true], [1, true], [1, true])
    expect(findSilences(makeClip([a, b], RATE), opts)).toEqual([])
    expect(findSilences(makeClip([a, a.slice()], RATE), opts)).toEqual([{ start: 1000, end: 2000 }])
  })

  it('counts quiet hiss under the threshold as silence', () => {
    const x = layout([1, true], [1, false], [1, true])
    for (let i = 1000; i < 2000; i++) x[i] = i % 2 ? 0.001 : -0.001 // -60 dBFS
    expect(findSilences(makeClip([x], RATE), opts)).toEqual([{ start: 1000, end: 2000 }])
  })
})

describe('trimSilenceEnds', () => {
  it('cuts both ends, keeping 20 ms next to the sound', () => {
    const x = layout([0.3, false], [1, true], [0.5, false])
    const { clip, changes } = trimSilenceEnds(makeClip([x], RATE), opts)
    // 300 - 20 cut at the start, 500 - 20 at the end
    expect(clipLength(clip)).toBe(1040)
    expect(clip.channels[0][19]).toBe(0)
    expect(clip.channels[0][20]).not.toBe(0)
    expect(mapPosition(300, changes)).toBe(20)
    expect(mapPosition(1300, changes)).toBe(1020)
  })

  it('does nothing when there is no quiet end', () => {
    const c = makeClip([layout([1, true])], RATE)
    const r = trimSilenceEnds(c, opts)
    expect(r.clip).toBe(c)
    expect(r.changes).toEqual([])
  })

  it('explains when everything is quiet', () => {
    expect(() => trimSilenceEnds(makeClip([new Float32Array(1000)], RATE), opts)).toThrow(
      AudioEditError,
    )
  })
})

describe('shortenPauses', () => {
  it('shortens each long pause to keepSeconds and keeps markers on their sound', () => {
    const x = layout(
      [1, true],
      [2, false],
      [1, true],
      [0.3, false],
      [1, true],
      [1.5, false],
      [1, true],
    )
    const c = makeClip([x], RATE)
    const { clip, changes } = shortenPauses(c, opts, 0.4)
    // Pauses of 2 s and 1.5 s become 0.4 s; the 0.3 s one is too short to count
    expect(clipLength(clip)).toBe(x.length - 1600 - 1100)
    expect(changes).toEqual([
      { at: 1200, removed: 1600, inserted: 0 },
      { at: 1200 + 400 + 1000 + 300 + 1000, removed: 1100, inserted: 0 },
    ])
    // Markers at the start of each loud piece land on the same sound
    const starts = [0, 3000, 4300, 6800]
    const mapped = starts.map((p) => mapPosition(p, changes))
    expect(mapped).toEqual([0, 1400, 2700, 4100])
    for (let k = 0; k < starts.length; k++) {
      expect(clip.channels[0][mapped[k] + 50]).toBe(x[starts[k] + 50])
    }
  })

  it('does nothing when no pause is long enough', () => {
    const c = makeClip([layout([1, true], [0.3, false], [1, true])], RATE)
    expect(shortenPauses(c, opts, 0.2).clip).toBe(c)
  })
})
