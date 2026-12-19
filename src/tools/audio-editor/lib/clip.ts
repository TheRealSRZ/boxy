/**
 * The sound being edited: one Float32Array per channel, values -1..1.
 * Clips are never changed in place. Every edit makes a new Clip (sharing
 * nothing it changed), so undo can keep the old ones.
 */
export interface Clip {
  readonly channels: readonly Float32Array[]
  readonly sampleRate: number
}

/** A stretch of a clip in samples, start inclusive, end exclusive, start < end */
export interface Span {
  start: number
  end: number
}

/**
 * A change to a clip's length at `at`: `removed` samples taken out, then
 * `inserted` put in their place. Structural edits report these so markers,
 * the cursor and the selection can follow the sound they were on.
 */
export interface Change {
  at: number
  removed: number
  inserted: number
}

/** The result of an edit that changes the clip's length */
export interface Edit {
  clip: Clip
  changes: Change[]
}

/** A named point on the timeline (in samples) */
export interface Marker {
  id: number
  at: number
  label: string
}

/**
 * Most samples (all channels together) a clip may hold: 1 GiB of Float32,
 * about 50 minutes of 48 kHz stereo. Undo copies need room too.
 */
export const MAX_SAMPLES = 2 ** 28

/** Something went wrong in a way people can fix; the message is a sentence for them */
export class AudioEditError extends Error {}

export function makeClip(channels: Float32Array[], sampleRate: number): Clip {
  if (!channels.length) throw new AudioEditError('This sound has no channels.')
  const n = channels[0].length
  if (channels.some((c) => c.length !== n)) throw new Error('Channels differ in length')
  return { channels, sampleRate }
}

export function emptyClip(channelCount: number, length: number, sampleRate: number): Clip {
  return makeClip(
    Array.from({ length: channelCount }, () => new Float32Array(length)),
    sampleRate,
  )
}

export function clipLength(c: Clip): number {
  return c.channels[0]?.length ?? 0
}

export function clipDuration(c: Clip): number {
  return clipLength(c) / c.sampleRate
}

export function clipBytes(c: Clip): number {
  return c.channels.reduce((sum, ch) => sum + ch.byteLength, 0)
}

/** The span, kept inside the clip; null (no selection) means the whole clip */
export function clampSpan(c: Clip, span: Span | null): Span {
  const n = clipLength(c)
  if (!span) return { start: 0, end: n }
  const a = Math.max(0, Math.min(n, Math.round(Math.min(span.start, span.end))))
  const b = Math.max(0, Math.min(n, Math.round(Math.max(span.start, span.end))))
  return { start: a, end: b }
}

export function spanLength(s: Span): number {
  return s.end - s.start
}

/** A copy of part of a clip */
export function sliceClip(c: Clip, span: Span | null): Clip {
  const s = clampSpan(c, span)
  return makeClip(
    c.channels.map((ch) => ch.slice(s.start, s.end)),
    c.sampleRate,
  )
}

/** Where a position ends up after some changes (inside a removed part → its start) */
export function mapPosition(pos: number, changes: readonly Change[]): number {
  let p = pos
  for (const ch of changes) {
    if (p <= ch.at) continue
    if (p < ch.at + ch.removed) p = ch.at
    else p += ch.inserted - ch.removed
  }
  return Math.max(0, p)
}

/** Where a span ends up after some changes, or null when nothing of it is left */
export function mapSpan(span: Span, changes: readonly Change[]): Span | null {
  const start = mapPosition(span.start, changes)
  const end = mapPosition(span.end, changes)
  return end > start ? { start, end } : null
}

export const secondsToSamples = (c: Clip, s: number) => Math.round(s * c.sampleRate)
export const samplesToSeconds = (c: Clip, n: number) => n / c.sampleRate
