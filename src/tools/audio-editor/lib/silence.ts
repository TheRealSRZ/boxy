// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Finding and removing quiet parts. Pure functions. */
import type { Clip, Edit, Span } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface SilenceOptions {
  /** Quieter than this counts as silence, dBFS (e.g. -45) */
  thresholdDb: number
  /** Only pauses at least this long count, seconds */
  minSeconds: number
}

export const DEFAULT_SILENCE: SilenceOptions = { thresholdDb: -45, minSeconds: 0.5 }

/** The quiet stretches, in order */
export function findSilences(c: Clip, o: SilenceOptions): Span[] {
  return todo()
}

/** Cut quiet parts from the very start and end */
export function trimSilenceEnds(c: Clip, o: SilenceOptions): Edit {
  return todo()
}

/** Shorten every pause longer than o.minSeconds down to `keepSeconds`, with short crossfades */
export function shortenPauses(c: Clip, o: SilenceOptions, keepSeconds: number): Edit {
  return todo()
}
