// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Cutting and joining: edits that change the clip's length. Pure functions. */
import type { Clip, Edit, Span } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

/** Keep only `span`; the rest is removed */
export function keepOnly(c: Clip, span: Span): Edit {
  return todo()
}

/**
 * Take `span` out and close the gap. A short crossfade (in ms, 0 for none)
 * over the join stops a click where the two ends meet.
 */
export function removeSpan(c: Clip, span: Span, crossfadeMs = 10): Edit {
  return todo()
}

/** Put `other` in at sample `at` (converted to this clip's channel count; rates must match) */
export function insertClip(c: Clip, at: number, other: Clip): Edit {
  return todo()
}

export function insertSilence(c: Clip, at: number, seconds: number): Edit {
  return todo()
}

/** Put a copy of `span` straight after it */
export function duplicateSpan(c: Clip, span: Span): Edit {
  return todo()
}

/** Swap `span` for `replacement`, which may be longer or shorter (e.g. after a speed change) */
export function replaceSpan(c: Clip, span: Span, replacement: Clip): Edit {
  return todo()
}

/** `other` with `channels` channels: mono is copied to each, more are mixed down or dropped */
export function matchChannels(other: Clip, channels: number): Clip {
  return todo()
}

/** Join clips end to end (same sample rate; channels follow the first) */
export function concatClips(clips: Clip[]): Clip {
  return todo()
}
