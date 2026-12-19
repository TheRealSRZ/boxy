/** Cutting and joining: edits that change the clip's length. Pure functions. */
import { AudioEditError, clampSpan, clipLength, makeClip } from './clip'
import type { Change, Clip, Edit, Span } from './clip'
import { checkSameRate, checkSize, msToSamples } from './dsp-util'

/** Keep only `span`; the rest is removed */
export function keepOnly(c: Clip, span: Span): Edit {
  const n = clipLength(c)
  const s = clampSpan(c, span)
  if (s.end <= s.start) throw new AudioEditError('Select the part you want to keep first.')
  if (s.start === 0 && s.end === n) return { clip: c, changes: [] }
  const clip = makeClip(
    c.channels.map((ch) => ch.slice(s.start, s.end)),
    c.sampleRate,
  )
  // The tail goes first so the head's position is still the same afterwards
  const changes: Change[] = []
  if (s.end < n) changes.push({ at: s.end, removed: n - s.end, inserted: 0 })
  if (s.start > 0) changes.push({ at: 0, removed: s.start, inserted: 0 })
  return { clip, changes }
}

/**
 * Take `span` out and close the gap. A short crossfade (in ms, 0 for none)
 * over the join stops a click where the two ends meet.
 */
export function removeSpan(c: Clip, span: Span, crossfadeMs = 10): Edit {
  return removeSpans(c, [span], crossfadeMs)
}

/**
 * Take several spans out in one pass (much faster than one removeSpan per
 * span on a long clip). Spans may come in any order and may overlap.
 *
 * The crossfade is centred on each join and equal-power (sin/cos): for
 * `crossfadeMs` the sound fading out (from just before the cut, running on
 * into the removed part) is blended with the sound fading in (from the end
 * of the removed part, running on past it). So the result is exactly as
 * long as the original minus the removed samples. Each half of a crossfade
 * is never longer than the kept sound on either side of its join (half of
 * it where another join shares that piece), so joins never overlap.
 *
 * Changes come in order, each in the positions left by the ones before it,
 * as mapPosition expects.
 */
export function removeSpans(c: Clip, spans: readonly Span[], crossfadeMs = 10): Edit {
  const n = clipLength(c)
  const cuts = mergeSpans(spans.map((s) => clampSpan(c, s)))
  if (!cuts.length) return { clip: c, changes: [] }
  let removed = 0
  for (const s of cuts) removed += s.end - s.start
  if (removed >= n) {
    throw new AudioEditError(
      "That would remove all of the sound. Select a smaller part, or use 'Keep selection' instead.",
    )
  }

  // Half-length of each join's crossfade
  const want = Math.floor(msToSamples(Math.max(0, crossfadeMs), c.sampleRate) / 2)
  const halves = cuts.map((s, k) => {
    const prevEnd = k > 0 ? cuts[k - 1].end : 0
    const nextStart = k < cuts.length - 1 ? cuts[k + 1].start : n
    const before = k > 0 ? Math.floor((s.start - prevEnd) / 2) : s.start
    const after = k < cuts.length - 1 ? Math.floor((nextStart - s.end) / 2) : n - s.end
    return Math.max(0, Math.min(want, before, after))
  })

  const channels = c.channels.map((ch) => {
    const out = new Float32Array(n - removed)
    let o = 0 // write position in out
    let from = 0 // next original sample to copy
    for (let k = 0; k < cuts.length; k++) {
      const { start, end } = cuts[k]
      const h = halves[k]
      // Straight copy up to the crossfade
      out.set(ch.subarray(from, start - h), o)
      o += start - h - from
      // Equal-power crossfade over 2h samples
      const x = 2 * h
      for (let i = 0; i < x; i++) {
        const t = ((i + 0.5) / x) * (Math.PI / 2)
        out[o + i] = ch[start - h + i] * Math.cos(t) + ch[end - h + i] * Math.sin(t)
      }
      o += x
      from = end + h
    }
    out.set(ch.subarray(from), o)
    return out
  })

  const changes: Change[] = []
  let shift = 0
  for (const s of cuts) {
    changes.push({ at: s.start - shift, removed: s.end - s.start, inserted: 0 })
    shift += s.end - s.start
  }
  return { clip: makeClip(channels, c.sampleRate), changes }
}

/** Sorted, non-empty, non-overlapping spans (touching ones joined) */
function mergeSpans(spans: Span[]): Span[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start)
  const out: Span[] = []
  for (const s of sorted) {
    const last = out[out.length - 1]
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end)
    else out.push({ start: s.start, end: s.end })
  }
  return out
}

/** Put `other` in at sample `at` (converted to this clip's channel count; rates must match) */
export function insertClip(c: Clip, at: number, other: Clip): Edit {
  checkSameRate(c, other)
  const add = matchChannels(other, c.channels.length)
  const m = clipLength(add)
  if (m === 0) return { clip: c, changes: [] }
  const n = clipLength(c)
  checkSize(n + m, c.channels.length)
  const p = Math.max(0, Math.min(n, Math.round(at)))
  const channels = c.channels.map((ch, i) => {
    const out = new Float32Array(n + m)
    out.set(ch.subarray(0, p), 0)
    out.set(add.channels[i], p)
    out.set(ch.subarray(p), p + m)
    return out
  })
  return { clip: makeClip(channels, c.sampleRate), changes: [{ at: p, removed: 0, inserted: m }] }
}

export function insertSilence(c: Clip, at: number, seconds: number): Edit {
  const m = Math.round(Math.max(0, seconds) * c.sampleRate)
  if (!(m > 0)) return { clip: c, changes: [] }
  const n = clipLength(c)
  checkSize(n + m, c.channels.length)
  const p = Math.max(0, Math.min(n, Math.round(at)))
  const channels = c.channels.map((ch) => {
    const out = new Float32Array(n + m)
    out.set(ch.subarray(0, p), 0)
    out.set(ch.subarray(p), p + m)
    return out
  })
  return { clip: makeClip(channels, c.sampleRate), changes: [{ at: p, removed: 0, inserted: m }] }
}

/** Put a copy of `span` straight after it */
export function duplicateSpan(c: Clip, span: Span): Edit {
  const s = clampSpan(c, span)
  const m = s.end - s.start
  if (m <= 0) return { clip: c, changes: [] }
  const n = clipLength(c)
  checkSize(n + m, c.channels.length)
  const channels = c.channels.map((ch) => {
    const out = new Float32Array(n + m)
    out.set(ch.subarray(0, s.end), 0)
    out.set(ch.subarray(s.start, s.end), s.end)
    out.set(ch.subarray(s.end), s.end + m)
    return out
  })
  return {
    clip: makeClip(channels, c.sampleRate),
    changes: [{ at: s.end, removed: 0, inserted: m }],
  }
}

/** Swap `span` for `replacement`, which may be longer or shorter (e.g. after a speed change) */
export function replaceSpan(c: Clip, span: Span, replacement: Clip): Edit {
  checkSameRate(c, replacement)
  const add = matchChannels(replacement, c.channels.length)
  const s = clampSpan(c, span)
  const n = clipLength(c)
  const removed = s.end - s.start
  const m = clipLength(add)
  if (n - removed + m === 0) {
    throw new AudioEditError('That would leave no sound at all. Select a smaller part.')
  }
  checkSize(n - removed + m, c.channels.length)
  const channels = c.channels.map((ch, i) => {
    const out = new Float32Array(n - removed + m)
    out.set(ch.subarray(0, s.start), 0)
    out.set(add.channels[i], s.start)
    out.set(ch.subarray(s.end), s.start + m)
    return out
  })
  return {
    clip: makeClip(channels, c.sampleRate),
    changes: [{ at: s.start, removed, inserted: m }],
  }
}

/**
 * `other` with `channels` channels: mono is copied to each, more are mixed
 * down or dropped. To one channel: the average of all. To fewer (not one):
 * the first ones are kept. To more: the channels are repeated in turn (so
 * mono goes to every channel, stereo to L R L R…). Copies are separate
 * arrays; channels kept as they are may be shared.
 */
export function matchChannels(other: Clip, channels: number): Clip {
  const have = other.channels.length
  if (channels < 1 || !Number.isInteger(channels)) throw new Error('Bad channel count')
  if (have === channels) return other
  if (channels === 1) return makeClip([averageChannels(other.channels)], other.sampleRate)
  checkSize(clipLength(other), channels)
  const out: Float32Array[] = []
  for (let i = 0; i < channels; i++) {
    out.push(i < have ? other.channels[i] : other.channels[i % have].slice())
  }
  return makeClip(out, other.sampleRate)
}

/** One array: the average of all the channels */
export function averageChannels(chs: readonly Float32Array[]): Float32Array {
  if (chs.length === 1) return chs[0].slice()
  const n = chs[0].length
  const out = new Float32Array(n)
  const k = 1 / chs.length
  if (chs.length === 2) {
    const a = chs[0]
    const b = chs[1]
    for (let i = 0; i < n; i++) out[i] = (a[i] + b[i]) * 0.5
    return out
  }
  for (const ch of chs) for (let i = 0; i < n; i++) out[i] += ch[i] * k
  return out
}

/** Join clips end to end (same sample rate; channels follow the first) */
export function concatClips(clips: Clip[]): Clip {
  if (!clips.length) throw new Error('Nothing to join')
  const first = clips[0]
  const count = first.channels.length
  const parts = clips.map((k) => {
    checkSameRate(first, k)
    return matchChannels(k, count)
  })
  let total = 0
  for (const p of parts) total += clipLength(p)
  checkSize(total, count)
  const channels = Array.from({ length: count }, (_, i) => {
    const out = new Float32Array(total)
    let o = 0
    for (const p of parts) {
      out.set(p.channels[i], o)
      o += p.channels[i].length
    }
    return out
  })
  return makeClip(channels, first.sampleRate)
}
