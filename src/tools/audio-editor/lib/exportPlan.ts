/** Export settings and the ffmpeg arguments they need. Pure functions. */
import type { Tags } from './decode'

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

/** Formats that lose some detail to get smaller; quality and bitrate apply to these */
export const LOSSY: readonly ExportFormat[] = ['mp3', 'm4a', 'ogg', 'opus', 'm4r']

/** Formats that can hold an album cover picture (JPEG or PNG) */
export const COVER_FORMATS: readonly ExportFormat[] = ['mp3', 'm4a', 'm4r', 'flac']

/** Bitrates people may type, in kbps, for each lossy format */
export const BITRATE_RANGE: Partial<Record<ExportFormat, { min: number; max: number }>> = {
  mp3: { min: 32, max: 320 },
  m4a: { min: 32, max: 320 },
  m4r: { min: 32, max: 320 },
  ogg: { min: 64, max: 500 },
  opus: { min: 6, max: 510 },
}

/** iPhone ringtones longer than this aren't offered as ringtones */
export const RINGTONE_MAX_SECONDS = 40

/** How many Advanced settings differ from the defaults (for the tab's badge) */
export function countExportAdvanced(o: ExportOptions): number {
  const d = DEFAULT_EXPORT
  return [
    o.sampleRate !== d.sampleRate,
    o.channels !== d.channels,
    o.bitDepth !== d.bitDepth,
    // The bitrate itself only counts while it's in use
    o.customBitrate !== d.customBitrate,
    o.vbr !== d.vbr,
    o.writeTags !== d.writeTags,
    o.keepCover !== d.keepCover,
    o.dither !== d.dither,
    o.fileName.trim() !== d.fileName,
  ].filter(Boolean).length
}

/** Settings that can't work together, as a sentence, or null */
export function checkExport(o: ExportOptions): string | null {
  const range = BITRATE_RANGE[o.format]
  // MP3 VBR picks its own bitrate, so the custom one isn't used then
  const usesBitrate = range && o.customBitrate && !(o.format === 'mp3' && o.vbr)
  if (usesBitrate && !(o.bitrate >= range.min && o.bitrate <= range.max))
    return `${EXPORT_TYPES[o.format].label} bitrates go from ${range.min} to ${range.max} kbps. Pick a bitrate in that range, or turn off the custom bitrate.`
  return null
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

/** Sample rates each encoder can write; others go to the nearest one. Missing = any rate. */
const RATES: Partial<Record<ExportFormat, number[]>> = {
  mp3: [48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000],
  m4a: [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000],
  m4r: [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000],
  opus: [48000],
}

/** Channels each encoder can write at most */
const MAX_CHANNELS: Partial<Record<ExportFormat, number>> = { mp3: 2, ogg: 8, opus: 8, flac: 8 }

/**
 * The sample rate a format will use for `wanted`: itself when allowed, else
 * the nearest allowed one. Rates above the highest allowed keep their family
 * (88.2 kHz → 44.1 kHz for MP3, not 48 kHz).
 */
export function snapRate(format: ExportFormat, wanted: number): number {
  const allowed = RATES[format]
  if (!allowed || allowed.includes(wanted)) return wanted
  const top = Math.max(...allowed)
  if (wanted > top) {
    const family = wanted % 11025 === 0 ? 11025 : wanted % 8000 === 0 ? 8000 : 0
    const same = family ? allowed.filter((r) => r % family === 0) : []
    return same.length ? Math.max(...same) : top
  }
  return allowed.reduce((best, r) => (Math.abs(r - wanted) < Math.abs(best - wanted) ? r : best))
}

const MP3_CBR = { high: 320, balanced: 192, small: 128 }
const MP3_VBR = { high: '0', balanced: '2', small: '5' }
const AAC = { high: 256, balanced: 192, small: 128 }
const VORBIS = { high: '8', balanced: '6', small: '3' }
const OPUS = { high: 192, balanced: 128, small: 64 }

/** Encoder arguments for the format, quality and bitrate */
function encoder(o: ExportOptions): string[] {
  const custom = o.customBitrate ? `${Math.round(o.bitrate)}k` : null
  switch (o.format) {
    case 'mp3':
      if (o.vbr) return ['-c:a', 'libmp3lame', '-q:a', MP3_VBR[o.quality]]
      return ['-c:a', 'libmp3lame', '-b:a', custom ?? `${MP3_CBR[o.quality]}k`]
    case 'm4a':
    case 'm4r':
      return ['-c:a', 'aac', '-b:a', custom ?? `${AAC[o.quality]}k`]
    case 'ogg':
      return custom
        ? ['-c:a', 'libvorbis', '-b:a', custom]
        : ['-c:a', 'libvorbis', '-q:a', VORBIS[o.quality]]
    case 'opus':
      // Complexity 5 and up crashes the whole browser tab with stereo sound in this
      // ffmpeg.wasm (checked in Chromium); 4 sounds nearly the same
      return ['-c:a', 'libopus', '-b:a', custom ?? `${OPUS[o.quality]}k`, '-compression_level', '4']
    case 'flac':
      return o.bitDepth === 16
        ? ['-c:a', 'flac', '-compression_level', '8', '-sample_fmt', 's16']
        : [
            '-c:a',
            'flac',
            '-compression_level',
            '8',
            '-sample_fmt',
            's32',
            '-bits_per_raw_sample',
            '24',
          ]
    case 'wav':
      return [
        '-c:a',
        o.bitDepth === 16 ? 'pcm_s16le' : o.bitDepth === 24 ? 'pcm_s24le' : 'pcm_f32le',
      ]
  }
}

/** The output container, named so ffmpeg doesn't guess it from the extension */
const MUXER: Record<ExportFormat, string> = {
  mp3: 'mp3',
  m4a: 'ipod',
  m4r: 'ipod',
  wav: 'wav',
  flac: 'flac',
  ogg: 'ogg',
  opus: 'opus',
}

/** Tags → ffmpeg's metadata keys, in the order they're written */
const TAG_KEYS: [keyof Tags, string][] = [
  ['title', 'title'],
  ['artist', 'artist'],
  ['album', 'album'],
  ['albumArtist', 'album_artist'],
  ['year', 'date'],
  ['genre', 'genre'],
  ['track', 'track'],
  ['comment', 'comment'],
]

/** Longest tag value written, in characters */
export const MAX_TAG_LENGTH = 1000

/** A tag value made safe for one argv item: no control characters or line breaks, not too long */
export function cleanTag(value: string): string {
  // oxlint-disable-next-line no-control-regex -- removing control characters is the point
  const flat = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim()
  return Array.from(flat).slice(0, MAX_TAG_LENGTH).join('').trim()
}

/**
 * ffmpeg arguments for one file; input 0 is raw f32le audio, input 1 the cover
 * when withCover. Every format has a plan, WAV too (pcm_s16le/s24le/f32le),
 * but lib/exporter.ts writes WAV itself with lib/wav.ts and only uses ffmpeg
 * to change its sample rate. Tags are written for every format but WAV.
 */
export function planExport(o: ExportOptions, src: SourceInfo, tags: Tags): ExportPlan {
  const type = EXPORT_TYPES[o.format]
  const sampleRate = snapRate(o.format, o.sampleRate || src.sampleRate)
  const wantedChannels =
    o.channels === 'mono' ? 1 : o.channels === 'stereo' ? 2 : Math.max(1, src.channels)
  const channels = Math.min(wantedChannels, MAX_CHANNELS[o.format] ?? wantedChannels)

  const args = ['-map', '0:a']
  const withCover = o.keepCover && src.hasCover && COVER_FORMATS.includes(o.format)
  if (withCover) args.push('-map', '1:v', '-c:v', 'copy', '-disposition:v:0', 'attached_pic')
  args.push(...encoder(o))
  // Rounding to 16 bits: dither in the resampler that makes the 16-bit samples
  if (o.dither && o.bitDepth === 16 && (o.format === 'flac' || o.format === 'wav'))
    args.push('-af', `aresample=osr=${sampleRate}:osf=s16:dither_method=triangular`)
  args.push('-ar', String(sampleRate), '-ac', String(channels))
  // More than two Opus channels need the surround channel mapping
  if (o.format === 'opus' && channels > 2) args.push('-mapping_family', '1')

  if (o.writeTags && o.format !== 'wav')
    for (const [key, name] of TAG_KEYS) {
      const value = cleanTag(tags[key] ?? '')
      if (value) args.push('-metadata', `${name}=${value}`)
    }
  // ID3v2.3 is what most players (and Windows) read covers and tags from
  if (o.format === 'mp3' && (withCover || o.writeTags)) args.push('-id3v2_version', '3')
  if (o.format === 'm4a' || o.format === 'm4r') args.push('-movflags', '+faststart')
  args.push('-f', MUXER[o.format])
  return { args, ext: type.ext, mime: type.mime, sampleRate, channels, withCover }
}

/** m:ss, for warnings */
function clock(seconds: number): string {
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A warning for these settings and this clip (e.g. ringtones over 40 s), or null */
export function exportWarning(o: ExportOptions, src: SourceInfo): string | null {
  if (o.format === 'm4r' && src.duration > RINGTONE_MAX_SECONDS + 0.05)
    return `iPhone ringtones can be up to ${RINGTONE_MAX_SECONDS} seconds; this one is ${clock(src.duration)}. Select a shorter part and save the selection, or the iPhone won't offer it as a ringtone.`
  if (o.format === 'opus' && o.sampleRate && o.sampleRate !== 48000)
    return 'Opus files are always 48 kHz, so the sample rate setting is not used for them.'
  if (LOSSY.includes(o.format) && o.sampleRate && o.sampleRate <= 16000)
    return `At ${o.sampleRate / 1000} kHz music sounds dull, like a phone call. It's fine for speech.`
  return null
}

/**
 * Fill the file name pattern; the result goes through safeName when downloaded.
 * `original` may include its extension. For parts, a pattern without {n} gets
 * the number added at the end so the files don't share one name.
 */
export function exportName(pattern: string, original: string, part: number | null): string {
  const base = original.replace(/\.[^./\\]{1,6}$/, '').trim() || 'audio'
  let p = pattern.trim() || DEFAULT_EXPORT.fileName
  if (part !== null && !p.includes('{n}')) p += ' {n}'
  const n = part === null ? '' : String(part).padStart(2, '0')
  const name = p
    .replaceAll('{name}', base)
    .replaceAll('{n}', n)
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-_.]+|[\s\-_]+$/g, '')
  return name || base
}
