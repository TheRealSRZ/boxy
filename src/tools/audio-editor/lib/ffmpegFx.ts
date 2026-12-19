// @ts-nocheck -- placeholder until this module is built; delete this line then
/**
 * Effects that need ffmpeg's filters: speed, pitch and noise reduction. The
 * clip goes in and comes out as raw 32-bit float samples, so nothing is lost.
 */
import type { Clip } from './clip'
import type { ExportProgress } from './exporter'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface TimePitch {
  /** Playback speed with the pitch kept, 0.25..4 (1 = unchanged) */
  tempo: number
  /** Semitones up (+) or down (-), length kept, -12..12 */
  semitones: number
}

/** ffmpeg -af filter text for a tempo and pitch change, or null when nothing changes */
export function timePitchFilter(o: TimePitch, sampleRate: number): string | null {
  void o
  void sampleRate
  return todo()
}

/** Noise reduction strength 1..3 (light, medium, strong) as an ffmpeg filter */
export function denoiseFilter(strength: 1 | 2 | 3): string {
  void strength
  return todo()
}

/** Run an ffmpeg audio filter over a clip. Throws AudioEditError or CancelledError. */
export async function runFilter(
  clip: Clip,
  filter: string,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Clip> {
  void clip
  void filter
  void onProgress
  void signal
  return todo()
}
