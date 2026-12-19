// @ts-nocheck -- placeholder until this component is built; delete this line then
import { forwardRef } from 'react'
import type { Clip, Marker, Span } from './lib/clip'

export interface WaveformProps {
  clip: Clip
  selection: Span | null
  onSelection: (s: Span | null) => void
  /** Where playback starts and pastes go, in samples (a thin line) */
  cursor: number
  onCursor: (at: number) => void
  /** Playback position while playing, else null; read every animation frame */
  getPlayhead: () => number | null
  playing: boolean
  markers: Marker[]
  onMarkerMove: (id: number, at: number) => void
  /** Selection edges and the cursor snap to the nearest zero crossing */
  snapToZero: boolean
  /** Accessible name, e.g. the file name */
  label: string
}

/** Zoom controls for keyboard shortcuts on the page */
export interface WaveformHandle {
  zoomIn(): void
  zoomOut(): void
  zoomFit(): void
  zoomToSelection(): void
  /** Scroll so this sample is in view */
  reveal(at: number): void
}

/** The waveform: overview strip, time ruler, channels, selection, markers, playhead, zoom */
export const Waveform = forwardRef<WaveformHandle, WaveformProps>(function Waveform(props, ref) {
  void props
  void ref
  return null
})
