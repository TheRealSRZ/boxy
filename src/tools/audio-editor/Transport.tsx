// @ts-nocheck -- placeholder until this component is built; delete this line then
import type { Span } from './lib/clip'

export interface TransportProps {
  playing: boolean
  loop: boolean
  sampleRate: number
  /** Clip length in samples */
  length: number
  cursor: number
  selection: Span | null
  /** Playback position while playing, else null; read every animation frame */
  getPlayhead: () => number | null
  onPlayPause: () => void
  /** Stop and go back to the cursor */
  onStop: () => void
  onToggleLoop: () => void
  onJump: (to: 'start' | 'end') => void
  /** From the typed Start / End / Length boxes */
  onSelection: (s: Span | null) => void
  onCursor: (at: number) => void
  /** 0..1, playback only (not the exported file) */
  volume: number
  onVolume: (v: number) => void
}

/** Play/pause, stop, loop, jump, the time display and typed selection times */
export function Transport(props: TransportProps) {
  void props
  return null
}
