/** Wording shared by the panels */
import type { Clip, Span } from '../lib/clip'
import { formatTime } from '../lib/timecode'
import type { EditorApi } from '../useEditor'

/** Reasons a button can't be used, worded the same everywhere */
export const NEED_SELECTION = 'Select part of the sound first: drag across the waveform.'

export function busyReason(editor: EditorApi): string | null {
  return editor.busy ? `Wait for “${editor.busy.label}” to finish.` : null
}

/** "the selection (0:12.300–0:18.000)" or "the whole clip" */
export function actsOnText(clip: Clip, selection: Span | null): string {
  if (!selection) return 'the whole clip'
  const r = clip.sampleRate
  return `the selection (${formatTime(selection.start / r)}–${formatTime(selection.end / r)})`
}
