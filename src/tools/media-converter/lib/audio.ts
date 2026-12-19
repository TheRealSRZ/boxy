import type { MediaInfo } from './probe'
import { PlanError, type Plan } from './plan'
import { ffTime, trimFromText, trimmedLength } from './time'

export type AudioFormat = 'mp3' | 'm4a' | 'wav' | 'flac' | 'ogg' | 'opus'
export type AudioQuality = 'high' | 'balanced' | 'small'

export interface AudioOptions {
  format: AudioFormat
  quality: AudioQuality
  // Advanced
  start: string
  end: string
  channels: 'original' | 'stereo' | 'mono'
  sampleRate: 0 | 48000 | 44100 | 22050 | 16000
  normalize: boolean
  /** Louder or quieter, in decibels */
  volume: number
  fadeIn: number
  fadeOut: number
  /** Playback speed, keeping the pitch */
  speed: number
  stripMetadata: boolean
}

export const DEFAULT_AUDIO: AudioOptions = {
  format: 'mp3',
  quality: 'balanced',
  start: '',
  end: '',
  channels: 'original',
  sampleRate: 0,
  normalize: false,
  volume: 0,
  fadeIn: 0,
  fadeOut: 0,
  speed: 1,
  stripMetadata: false,
}

export const LOSSLESS: AudioFormat[] = ['wav', 'flac']

export const AUDIO_TYPES: Record<AudioFormat, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
}

export function countAudioAdvanced(o: AudioOptions): number {
  return [
    o.start.trim() !== '' || o.end.trim() !== '',
    o.channels !== 'original',
    o.sampleRate !== 0,
    o.normalize,
    o.volume !== 0,
    o.fadeIn > 0 || o.fadeOut > 0,
    o.speed !== 1,
    o.stripMetadata,
  ].filter(Boolean).length
}

export function checkAudio(o: AudioOptions): string | null {
  const trim = trimFromText(o.start, o.end)
  return 'error' in trim ? trim.error : null
}

/** Encoder settings for each format and quality */
function encoder(format: AudioFormat, q: AudioQuality): string[] {
  switch (format) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', { high: '320k', balanced: '192k', small: '128k' }[q]]
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', { high: '256k', balanced: '192k', small: '128k' }[q]]
    case 'ogg':
      return ['-c:a', 'libvorbis', '-q:a', { high: '8', balanced: '6', small: '3' }[q]]
    case 'opus':
      // Stereo libopus at complexity 5+ crashes the browser tab in this ffmpeg.wasm build
      return [
        '-c:a',
        'libopus',
        '-b:a',
        { high: '192k', balanced: '128k', small: '64k' }[q],
        '-compression_level',
        '4',
      ]
    case 'flac':
      return ['-c:a', 'flac', '-compression_level', '8']
    case 'wav':
      return ['-c:a', 'pcm_s16le']
  }
}

/** Sample rates each encoder can write; others are converted to the nearest one */
const RATES: Partial<Record<AudioFormat, number[]>> = {
  mp3: [48000, 44100, 32000, 24000, 22050, 16000],
  opus: [48000],
}

export function planAudio(o: AudioOptions, info: MediaInfo): Plan {
  const a = info.audio
  if (!a)
    throw new PlanError(
      'This file has no sound in it. Use Convert video or Video to GIF for its picture.',
    )
  const trim = trimFromText(o.start, o.end)
  if ('error' in trim) throw new PlanError(trim.error)
  if (info.duration && trim.start >= info.duration)
    throw new PlanError(
      'The start is after the end of this file. Pick an earlier start in Advanced.',
    )
  const length = trimmedLength(trim, info.duration) / o.speed

  const filters: string[] = []
  if (o.speed !== 1) filters.push(`atempo=${o.speed}`)
  if (o.normalize) filters.push('loudnorm=I=-16:TP=-1.5:LRA=11')
  if (o.volume) filters.push(`volume=${o.volume}dB`)
  if (o.fadeIn > 0) filters.push(`afade=t=in:st=0:d=${ffTime(o.fadeIn)}`)
  if (o.fadeOut > 0 && length > 0)
    filters.push(
      `afade=t=out:st=${ffTime(Math.max(0, length - o.fadeOut))}:d=${ffTime(Math.min(o.fadeOut, length))}`,
    )

  const args = ['-map', '0:a:0']
  // Keep the album cover where the format can hold one
  const cover = info.cover && !o.stripMetadata && ['mp3', 'm4a', 'flac'].includes(o.format)
  if (cover) args.push('-map', '0:v:0', '-c:v', 'copy', '-disposition:v:0', 'attached_pic')
  else args.push('-vn')
  if (filters.length) args.push('-af', filters.join(','))
  args.push(...encoder(o.format, o.quality))
  if (o.channels !== 'original') args.push('-ac', o.channels === 'mono' ? '1' : '2')

  // loudnorm works at 192 kHz, so always set the rate when it's on
  let rate = o.sampleRate || (o.normalize ? a.sampleRate || 48000 : 0)
  const allowed = RATES[o.format]
  if (allowed && rate && !allowed.includes(rate))
    rate = allowed.reduce((best, r) => (Math.abs(r - rate) < Math.abs(best - rate) ? r : best))
  if (rate) args.push('-ar', String(rate))

  if (o.stripMetadata) args.push('-map_metadata', '-1', '-map_chapters', '-1')
  if (o.format === 'm4a') args.push('-movflags', '+faststart')

  const trimmed = trim.start > 0 || trim.length !== null
  return {
    input: trimmed
      ? [
          ...(trim.start > 0 ? ['-ss', ffTime(trim.start)] : []),
          ...(trim.length !== null ? ['-t', ffTime(trim.length)] : []),
        ]
      : [],
    args,
    ext: o.format,
    mime: AUDIO_TYPES[o.format],
    duration: length,
  }
}
