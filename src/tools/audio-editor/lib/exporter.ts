// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Turning a Clip into a file */
import type { Clip } from './clip'
import type { Cover, Tags } from './decode'
import type { ExportOptions } from './exportPlan'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface ExportProgress {
  step: 'download' | 'encode'
  /** 0..1, or null when unknown */
  fraction: number | null
}

/**
 * Encode one clip. WAV is written here; everything else goes through ffmpeg
 * (src/lib/ffmpegEngine.ts), downloading it first if needed. Throws
 * AudioEditError with a sentence for people, or CancelledError on abort.
 */
export async function exportClip(
  clip: Clip,
  o: ExportOptions,
  tags: Tags,
  cover: Cover | null,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Blob> {
  void clip
  void o
  void tags
  void cover
  void onProgress
  void signal
  return todo()
}

/** Cancel was pressed */
export class CancelledError extends Error {}

/** Bytes of ffmpeg still to download before a lossy export (0 when cached) */
export async function encoderDownloadSize(): Promise<number> {
  return todo()
}
