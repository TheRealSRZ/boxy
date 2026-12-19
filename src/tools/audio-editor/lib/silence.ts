/** Finding and removing quiet parts. Pure functions. */
import { AudioEditError, clipLength } from './clip'
import type { Clip, Edit, Span } from './clip'
import { dbToGain, msToSamples } from './dsp-util'
import { keepOnly, removeSpans } from './edits'

export interface SilenceOptions {
  /** Quieter than this counts as silence, dBFS (e.g. -45) */
  thresholdDb: number
  /** Only pauses at least this long count, seconds */
  minSeconds: number
}

export const DEFAULT_SILENCE: SilenceOptions = { thresholdDb: -45, minSeconds: 0.5 }

/** Length of the windows the level is measured over */
const WINDOW_MS = 10
/** Sound kept next to speech when trimming, so word edges aren't clipped */
const PAD_MS = 20
/** Crossfade where a shortened pause is joined */
const JOIN_MS = 10

/**
 * Quiet stretches made of whole 10 ms windows (the last may be shorter).
 * A window is quiet when the RMS of every channel is under the threshold.
 * `minSamples` 0 keeps every stretch.
 */
function quietRuns(c: Clip, thresholdDb: number, minSamples: number): Span[] {
  const n = clipLength(c)
  const w = msToSamples(WINDOW_MS, c.sampleRate, 1)
  const thr = dbToGain(thresholdDb)
  const thrSq = thr * thr
  const out: Span[] = []
  let runStart = -1
  for (let a = 0; a < n; a += w) {
    const b = Math.min(n, a + w)
    // Quiet only when no channel's mean square reaches the threshold
    let quiet = true
    for (const ch of c.channels) {
      let sum = 0
      for (let i = a; i < b; i++) sum += ch[i] * ch[i]
      if (sum / (b - a) >= thrSq) {
        quiet = false
        break
      }
    }
    if (quiet) {
      if (runStart < 0) runStart = a
    } else if (runStart >= 0) {
      if (a - runStart >= minSamples) out.push({ start: runStart, end: a })
      runStart = -1
    }
  }
  if (runStart >= 0 && n - runStart >= minSamples) out.push({ start: runStart, end: n })
  return out
}

/** The quiet stretches, in order */
export function findSilences(c: Clip, o: SilenceOptions): Span[] {
  const min = Math.max(1, Math.round(Math.max(0, o.minSeconds) * c.sampleRate))
  return quietRuns(c, o.thresholdDb, min)
}

/**
 * Cut quiet parts from the very start and end. Any length of quiet there
 * counts (minSeconds is for pauses in the middle); 20 ms is kept next to
 * the sound so the first and last words aren't clipped.
 */
export function trimSilenceEnds(c: Clip, o: SilenceOptions): Edit {
  const n = clipLength(c)
  const runs = quietRuns(c, o.thresholdDb, 0)
  if (runs.length === 1 && runs[0].start === 0 && runs[0].end === n) {
    throw new AudioEditError(
      'All of this sound is quieter than the threshold, so nothing would be left. Try a lower threshold.',
    )
  }
  const pad = msToSamples(PAD_MS, c.sampleRate)
  let start = 0
  let end = n
  const first = runs[0]
  const last = runs[runs.length - 1]
  if (first && first.start === 0) start = Math.max(0, first.end - pad)
  if (last && last.end === n) end = Math.min(n, last.start + pad)
  if (start === 0 && end === n) return { clip: c, changes: [] }
  return keepOnly(c, { start, end })
}

/**
 * Shorten every pause longer than o.minSeconds down to `keepSeconds`, with
 * short crossfades. The middle of each pause is taken out, so half of what
 * is kept stays on each side. Done in one pass; the changes come in order
 * (each in the positions left by the ones before), as mapPosition expects.
 */
export function shortenPauses(c: Clip, o: SilenceOptions, keepSeconds: number): Edit {
  const keep = Math.round(Math.max(0, keepSeconds) * c.sampleRate)
  const cuts: Span[] = []
  for (const p of findSilences(c, o)) {
    const len = p.end - p.start
    if (len <= keep) continue
    const head = Math.floor(keep / 2)
    cuts.push({ start: p.start + head, end: p.end - (keep - head) })
  }
  if (!cuts.length) return { clip: c, changes: [] }
  return removeSpans(c, cuts, JOIN_MS)
}
