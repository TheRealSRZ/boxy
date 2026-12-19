// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Opening a file (audio, or a video for its sound) as a Clip */
import type { Clip } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface Tags {
  title: string
  artist: string
  album: string
  albumArtist: string
  year: string
  genre: string
  track: string
  comment: string
}

export const EMPTY_TAGS: Tags = {
  title: '',
  artist: '',
  album: '',
  albumArtist: '',
  year: '',
  genre: '',
  track: '',
  comment: '',
}

export interface Cover {
  data: Uint8Array
  mime: string
}

export interface OpenedAudio {
  clip: Clip
  /** e.g. "MP3", "M4A (AAC)", "WebM video (Opus)" */
  format: string
  tags: Tags
  cover: Cover | null
  /** How it was read, for the console and tests */
  via: 'mediabunny' | 'webaudio' | 'ffmpeg'
}

export interface OpenProgress {
  /** 'decode' while reading the sound; 'download' while fetching ffmpeg (only for odd formats) */
  step: 'decode' | 'download'
  /** 0..1, or null when unknown */
  fraction: number | null
}

/**
 * Read `file`. Throws AudioEditError (from ./clip) with a sentence for people
 * when it has no sound, can't be read, or is too long (MAX_SAMPLES).
 */
export async function openAudio(
  file: File,
  onProgress: (p: OpenProgress) => void,
  signal: AbortSignal,
): Promise<OpenedAudio> {
  void file
  void onProgress
  void signal
  return todo()
}
