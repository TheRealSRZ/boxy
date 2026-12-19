// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Export settings and the ffmpeg arguments they need. Pure functions. */
import type { Tags } from './decode'

const todo = (): never => {
  throw new Error('Not built yet')
}

export type ExportFormat = 'mp3' | 'm4a' | 'wav' | 'flac' | 'ogg' | 'opus' | 'm4r'
export type ExportQuality = 'high' | 'balanced' | 'small'

export interface ExportOptions {
  format: ExportFormat
  quality: ExportQuality
  /** What to save: everything, the selection, or one file per part between markers */
  what: 'all' | 'selection' | 'markers'
  // Advanced
  /** 0 = same as the clip */
  sampleRate: 0 | 48000 | 44100 | 32000 | 22050 | 16000 | 8000
  channels: 'original' | 'stereo' | 'mono'
  /** WAV: 16, 24 or 32 (float). FLAC: 16 or 24 (32 is written as 24) */
  bitDepth: 16 | 24 | 32
  /** Lossy formats: use `bitrate` instead of the quality's */
  customBitrate: boolean
  /** kbps */
  bitrate: number
  /** MP3: variable bitrate (smaller for the same quality) */
  vbr: boolean
  /** Write the song tags (title, artist…) into the file */
  writeTags: boolean
  /** Keep the album cover picture the original had */
  keepCover: boolean
  /** Add faint noise when lowering to 16 or 24 bits, which hides rounding */
  dither: boolean
  /** File name without extension; {name} = original name, {n} = part number */
  fileName: string
}

export const DEFAULT_EXPORT: ExportOptions = {
  format: 'mp3',
  quality: 'balanced',
  what: 'all',
  sampleRate: 0,
  channels: 'original',
  bitDepth: 16,
  customBitrate: false,
  bitrate: 192,
  vbr: false,
  writeTags: true,
  keepCover: true,
  dither: true,
  fileName: '{name} (edited)',
}

export const EXPORT_TYPES: Record<ExportFormat, { ext: string; mime: string; label: string }> = {
  mp3: { ext: 'mp3', mime: 'audio/mpeg', label: 'MP3' },
  m4a: { ext: 'm4a', mime: 'audio/mp4', label: 'M4A (AAC)' },
  wav: { ext: 'wav', mime: 'audio/wav', label: 'WAV' },
  flac: { ext: 'flac', mime: 'audio/flac', label: 'FLAC' },
  ogg: { ext: 'ogg', mime: 'audio/ogg', label: 'OGG (Vorbis)' },
  opus: { ext: 'opus', mime: 'audio/ogg', label: 'Opus' },
  m4r: { ext: 'm4r', mime: 'audio/mp4', label: 'iPhone ringtone (M4R)' },
}

/** How many Advanced settings differ from the defaults (for the tab's badge) */
export function countExportAdvanced(o: ExportOptions): number {
  void o
  return todo()
}

/** Settings that can't work together, as a sentence, or null */
export function checkExport(o: ExportOptions): string | null {
  void o
  return todo()
}

export interface SourceInfo {
  sampleRate: number
  channels: number
  /** Seconds */
  duration: number
  hasCover: boolean
}

export interface ExportPlan {
  /** ffmpeg arguments after the inputs, before the output name */
  args: string[]
  ext: string
  mime: string
  /** Sample rate and channels of the result */
  sampleRate: number
  channels: number
  /** The cover is given as a second input */
  withCover: boolean
}

/** ffmpeg arguments for one file; input 0 is raw f32le audio, input 1 the cover when withCover */
export function planExport(o: ExportOptions, src: SourceInfo, tags: Tags): ExportPlan {
  void o
  void src
  void tags
  return todo()
}

/** A warning for these settings and this clip (e.g. ringtones over 40 s), or null */
export function exportWarning(o: ExportOptions, src: SourceInfo): string | null {
  void o
  void src
  return todo()
}

/** Fill the file name pattern; the result goes through safeName when downloaded */
export function exportName(pattern: string, original: string, part: number | null): string {
  void pattern
  void original
  void part
  return todo()
}
