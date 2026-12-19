/**
 * The editor's undoable state and the pure rules for moving it along with
 * edits: markers, the cursor and the selection follow the sound they were on.
 */
import {
  clampSpan,
  clipLength,
  mapPosition,
  mapSpan,
  type Change,
  type Clip,
  type Edit,
  type Marker,
  type Span,
} from './lib/clip'
import type { Cover, Tags } from './lib/decode'

/** A file (or recording) open in the editor */
export interface EditorDoc {
  /** New for every file opened, so the editor starts fresh */
  id: number
  /** File name, e.g. "song.mp3" */
  name: string
  /** e.g. "MP3", "Recording" */
  format: string
  tags: Tags
  cover: Cover | null
  clip: Clip
}

/** One undo step: the sound and where everything sits on it */
export interface EditorState {
  clip: Clip
  /** null = nothing selected (edits act on the whole clip) */
  selection: Span | null
  /** Where playback starts and pastes go, in samples */
  cursor: number
  markers: Marker[]
}

export function initialState(clip: Clip): EditorState {
  return { clip, selection: null, cursor: 0, markers: [] }
}

/** The sample arrays a state holds, for History's memory count */
export const stateArrays = (s: EditorState) => s.clip.channels

/**
 * Markers after some changes. A marker strictly inside a removed stretch is
 * dropped (its sound is gone); the others move with the sound around them.
 */
export function mapMarkers(markers: readonly Marker[], changes: readonly Change[]): Marker[] {
  const out: Marker[] = []
  for (const m of markers) {
    let p = m.at
    let gone = false
    for (const ch of changes) {
      if (p <= ch.at) continue
      if (p < ch.at + ch.removed) {
        gone = true
        break
      }
      p += ch.inserted - ch.removed
    }
    if (!gone) out.push({ ...m, at: Math.max(0, p) })
  }
  return out.sort((a, b) => a.at - b.at)
}

/**
 * The state after a structural edit: markers, cursor and selection mapped
 * through its changes, all kept inside the new clip.
 */
export function applyEdit(s: EditorState, edit: Edit): EditorState {
  const n = clipLength(edit.clip)
  const selection = s.selection ? mapSpan(s.selection, edit.changes) : null
  return {
    clip: edit.clip,
    selection: selection ? clampOrNull(selection, n) : null,
    cursor: Math.min(n, mapPosition(s.cursor, edit.changes)),
    markers: mapMarkers(s.markers, edit.changes).filter((m) => m.at <= n),
  }
}

/** A span kept inside 0..length, or null when nothing of it is left */
export function clampOrNull(span: Span, length: number): Span | null {
  const start = Math.max(0, Math.min(length, Math.round(span.start)))
  const end = Math.max(0, Math.min(length, Math.round(span.end)))
  return end > start ? { start, end } : null
}

/** A selection a person made, tidied: in order, inside the clip, null when empty */
export function tidySelection(clip: Clip, span: Span | null): Span | null {
  if (!span) return null
  const s = clampSpan(clip, span)
  return s.end > s.start ? s : null
}

/**
 * The parts between markers, for "one file per part": from the start to the
 * first marker, between each pair, and from the last to the end. Parts
 * shorter than `minSamples` (markers on top of each other) are skipped.
 */
export function markerParts(length: number, markers: readonly Marker[], minSamples = 1): Span[] {
  const cuts = [...new Set(markers.map((m) => Math.round(m.at)))]
    .filter((at) => at > 0 && at < length)
    .sort((a, b) => a - b)
  const edges = [0, ...cuts, length]
  const parts: Span[] = []
  for (let i = 0; i + 1 < edges.length; i++)
    if (edges[i + 1] - edges[i] >= minSamples) parts.push({ start: edges[i], end: edges[i + 1] })
  return parts
}

/** The next marker id and a default name ("Marker 3") that isn't taken */
export function newMarker(markers: readonly Marker[], at: number): Marker {
  const id = markers.reduce((max, m) => Math.max(max, m.id), 0) + 1
  const names = new Set(markers.map((m) => m.label))
  let k = markers.length + 1
  while (names.has(`Marker ${k}`)) k++
  return { id, at, label: `Marker ${k}` }
}

/** Markers with one added, in time order */
export function addMarker(markers: readonly Marker[], at: number): Marker[] {
  return [...markers, newMarker(markers, at)].sort((a, b) => a.at - b.at)
}

/**
 * What to play for the Play button: the selection (from the cursor when it's
 * inside it), else from the cursor to the end. Looping plays the whole
 * selection, or the whole clip, round and round.
 */
export function playRange(
  length: number,
  selection: Span | null,
  cursor: number,
  loop: boolean,
): { from: number; to: number; loop: boolean } {
  if (selection) {
    const inside = cursor >= selection.start && cursor < selection.end
    return { from: inside && !loop ? cursor : selection.start, to: selection.end, loop }
  }
  if (loop) return { from: 0, to: length, loop: true }
  return { from: cursor >= length ? 0 : cursor, to: length, loop: false }
}

/** The part an effect preview plays: the selection, or the first `seconds` of the clip */
export function previewSpan(clip: Clip, selection: Span | null, seconds = 15): Span {
  if (selection) return clampSpan(clip, selection)
  return { start: 0, end: Math.min(clipLength(clip), Math.round(seconds * clip.sampleRate)) }
}
