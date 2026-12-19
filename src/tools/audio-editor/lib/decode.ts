/**
 * Opening a file (audio, or a video for its sound) as a Clip. Three ways are
 * tried in turn:
 * 1. Mediabunny reads the file and the browser's WebCodecs decoder decodes
 *    it (MP3, WAV, FLAC, OGG, M4A/MP4/MOV, WebM/MKV, AAC), at its own rate.
 * 2. The browser's Web Audio decoder (decodeAudioData), for codecs that
 *    WebCodecs can't decode in this browser.
 * 3. ffmpeg.wasm (downloaded the first time), for everything else: WMA, AMR,
 *    AIFF, AC-3, odd containers.
 */
import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { AudioEditError, makeClip, MAX_SAMPLES, type Clip } from './clip'
import { asFloats, CancelledError, explain, IN_DIR, runFfmpeg } from './io-ffmpeg'
import { deinterleave } from './wav'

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

/** Web Audio needs the whole file in memory at once, so bigger files go to ffmpeg */
const WEBAUDIO_MAX_BYTES = 512 * 1024 ** 2

/** Covers bigger than this are left out (they'd be odd, and slow every export) */
const MAX_COVER_BYTES = 16 * 1024 ** 2

const NO_SOUND = 'This file has no sound in it. Pick an audio file, or a video with sound.'

/** The sentence for a sound too long to edit, naming the limit for its rate and channels */
export function tooLongMessage(sampleRate: number, channels: number): string {
  const minutes = Math.floor(MAX_SAMPLES / (sampleRate * Math.max(1, channels)) / 60)
  const kind = channels === 1 ? 'mono' : channels === 2 ? 'stereo' : `${channels}-channel`
  return `This sound is too long to edit here: the editor holds up to ${minutes} minutes of ${kind} sound at ${formatRate(sampleRate)}. Cut it into shorter parts with another app (or the media converter's Start and End), then open a part.`
}

function formatRate(rate: number): string {
  return `${Number((rate / 1000).toFixed(1))} kHz`
}

/** Throw when this much sound wouldn't fit */
export function checkSize(seconds: number, sampleRate: number, channels: number): void {
  if (seconds > 0 && seconds * sampleRate * channels > MAX_SAMPLES)
    throw new AudioEditError(tooLongMessage(sampleRate, channels))
}

/** Read `file`. Throws AudioEditError (from ./clip) with a sentence for people
 * when it has no sound, can't be read, or is too long (MAX_SAMPLES), and
 * CancelledError (from ./exporter) when `signal` aborts. */
export async function openAudio(
  file: File,
  onProgress: (p: OpenProgress) => void,
  signal: AbortSignal,
): Promise<OpenedAudio> {
  if (!file.size) throw new AudioEditError('This file is empty. Pick another one.')
  const check = () => {
    if (signal.aborted) throw new CancelledError()
  }
  onProgress({ step: 'decode', fraction: null })

  // 1. Mediabunny: also reads the tags and details that the other ways use
  const mb = await import('./io-mediabunny').then((m) => m.probe(file)).catch(() => null)
  check()
  let format = mb?.format ?? labelFromName(file.name)
  const tags = mb?.tags ?? { ...EMPTY_TAGS }
  const cover = mb?.cover && mb.cover.data.byteLength <= MAX_COVER_BYTES ? mb.cover : null
  try {
    if (mb) {
      if (mb.noAudio) throw new AudioEditError(NO_SOUND)
      if (mb.sampleRate && mb.channels) checkSize(mb.duration, mb.sampleRate, mb.channels)
      if (mb.canDecode) {
        try {
          const clip = await mb.decode(onProgress, signal)
          return { clip, format, tags, cover, via: 'mediabunny' }
        } catch (e) {
          if (e instanceof AudioEditError || signal.aborted) throw e
          console.info("WebCodecs couldn't decode this file; trying Web Audio", e)
        }
      }
    }
  } finally {
    mb?.dispose()
  }
  check()

  // 2. Web Audio, at the file's own rate when Mediabunny found it
  if (file.size <= WEBAUDIO_MAX_BYTES && typeof OfflineAudioContext !== 'undefined') {
    try {
      const clip = await decodeWebAudio(file, mb?.sampleRate || 48000)
      check()
      return { clip, format, tags, cover, via: 'webaudio' }
    } catch (e) {
      if (e instanceof AudioEditError || signal.aborted) throw e
      console.info("Web Audio couldn't decode this file; trying ffmpeg", e)
    }
  }
  check()

  // 3. ffmpeg
  const got = await decodeFfmpeg(file, onProgress, signal)
  format = mb?.format ?? got.format
  return {
    clip: got.clip,
    format,
    tags: mb ? tags : got.tags,
    cover: cover ?? got.cover,
    via: 'ffmpeg',
  }
}

/** Exported for the browser checks; openAudio uses it when WebCodecs can't decode */
export async function decodeWebAudio(file: File, rate: number): Promise<Clip> {
  // decodeAudioData resamples to the context's rate, so use the file's own
  const safeRate = Math.min(768000, Math.max(3000, rate))
  const ctx = new OfflineAudioContext(1, 1, safeRate)
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
  if (!buffer.length) throw new Error('No samples')
  if (buffer.length * buffer.numberOfChannels > MAX_SAMPLES)
    throw new AudioEditError(tooLongMessage(buffer.sampleRate, buffer.numberOfChannels))
  const channels: Float32Array[] = []
  for (let i = 0; i < buffer.numberOfChannels; i++) channels.push(buffer.getChannelData(i))
  return makeClip(channels, buffer.sampleRate)
}

/** The extension in capitals, for files only ffmpeg or Web Audio could read */
export function labelFromName(name: string): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]
  return ext ? ext.toUpperCase() : 'Audio'
}

// ---------------------------------------------------------------------------
// ffmpeg

interface ProbeStream {
  codec_type?: string
  codec_name?: string
  sample_rate?: string
  channels?: number
  duration?: string
  disposition?: { attached_pic?: number }
}

interface ProbeJson {
  streams?: ProbeStream[]
  format?: { duration?: string; format_name?: string; tags?: Record<string, string> }
}

export interface FfprobeInfo {
  sampleRate: number
  channels: number
  duration: number
  codec: string
  container: string
  hasVideo: boolean
  /** Codec of an album cover picture, or '' */
  coverCodec: string
  tags: Tags
}

/**
 * What ffprobe says, reduced to what opening needs; null when the file has
 * tracks but no sound. Throws when ffprobe found nothing it could read.
 */
export function parseFfprobe(json: string): FfprobeInfo | null {
  const raw = JSON.parse(json) as ProbeJson
  const streams = raw.streams ?? []
  if (!streams.length) throw new Error('Nothing readable')
  const a = streams.find((s) => s.codec_type === 'audio')
  if (!a) return null
  const pic = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic)
  const video = streams.some((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const durations = [a.duration, raw.format?.duration].map(Number)
  const t: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw.format?.tags ?? {}))
    if (typeof v === 'string') t[k.toLowerCase()] = v
  return {
    sampleRate: Number(a.sample_rate) || 0,
    channels: a.channels ?? 0,
    duration: durations.find((d) => Number.isFinite(d) && d > 0) ?? 0,
    codec: a.codec_name ?? '',
    container: raw.format?.format_name ?? '',
    hasVideo: video,
    coverCodec: pic?.codec_name ?? '',
    tags: cleanTags({
      title: t.title,
      artist: t.artist ?? t.author,
      album: t.album,
      albumArtist: t.album_artist ?? t.albumartist,
      year: (t.date ?? t.year ?? '').slice(0, 4),
      genre: t.genre,
      track: t.track ?? t.tracknumber,
      comment: t.comment ?? t.description,
    }),
  }
}

/** Tags trimmed, flattened to one line and capped, with every field present */
export function cleanTags(t: Partial<Record<keyof Tags, string | undefined>>): Tags {
  const out = { ...EMPTY_TAGS }
  for (const key of Object.keys(out) as (keyof Tags)[]) {
    const v = t[key]
    if (typeof v === 'string')
      // oxlint-disable-next-line no-control-regex -- removing control characters is the point
      out[key] = Array.from(v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim())
        .slice(0, 1000)
        .join('')
  }
  return out
}

const CODEC_LABELS: Record<string, string> = {
  aac: 'AAC',
  mp3: 'MP3',
  opus: 'Opus',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  alac: 'ALAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  wmav1: 'WMA',
  wmav2: 'WMA',
  wmapro: 'WMA Pro',
  wmalossless: 'WMA Lossless',
  amr_nb: 'AMR',
  amr_wb: 'AMR-WB',
}

/** A short name for what ffprobe found, like "WMA" or "AVI video (MP3)" */
export function ffmpegLabel(info: FfprobeInfo): string {
  const c = info.container.split(',')[0]
  const codec =
    CODEC_LABELS[info.codec] ?? (/^pcm_/.test(info.codec) ? 'PCM' : info.codec.toUpperCase())
  if (c === 'aiff') return 'AIFF'
  if (c === 'wv') return 'WavPack'
  if (c === 'asf')
    return info.hasVideo
      ? `WMV video (${codec})`
      : codec.startsWith('WMA')
        ? codec
        : `ASF (${codec})`
  if (c === 'amr') return 'AMR'
  if (c === 'ac3' || c === 'eac3') return codec
  if (c === 'caf') return `CAF (${codec})`
  const name =
    c === 'matroska'
      ? info.hasVideo
        ? 'MKV'
        : 'MKA'
      : c === 'mov'
        ? info.hasVideo
          ? 'MP4'
          : 'M4A'
        : c === 'mpegts'
          ? 'MPEG-TS'
          : c.toUpperCase()
  if (info.hasVideo) return `${name} video (${codec})`
  return name && name !== codec ? `${name} (${codec})` : codec
}

const COVER_TYPES: Record<string, { ext: string; mime: string }> = {
  mjpeg: { ext: 'jpg', mime: 'image/jpeg' },
  png: { ext: 'png', mime: 'image/png' },
}

/** Keep the extension (ffmpeg guesses some formats from it); drop anything odd */
function inputName(name: string): string {
  const ext = /\.[a-z0-9]{1,5}$/i.exec(name)?.[0] ?? ''
  return `input${ext.toLowerCase()}`
}

async function decodeFfmpeg(
  file: File,
  onProgress: (p: OpenProgress) => void,
  signal: AbortSignal,
): Promise<{ clip: Clip; format: string; tags: Tags; cover: Cover | null }> {
  const name = inputName(file.name)
  const input = `${IN_DIR}/${name}`
  const probe = async (ffmpeg: FFmpeg): Promise<FfprobeInfo> => {
    await ffmpeg.ffprobe(
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        input,
        '-o',
        '/probe.json',
      ],
      90_000,
    )
    let info: FfprobeInfo | null
    try {
      info = parseFfprobe((await ffmpeg.readFile('/probe.json', 'utf8')) as string)
    } catch {
      throw new AudioEditError(explain([], true))
    }
    if (!info) throw new AudioEditError(NO_SOUND)
    if (!info.sampleRate || !info.channels) throw new AudioEditError(explain([], true))
    checkSize(info.duration, info.sampleRate, info.channels)
    return info
  }
  const { data, extra, probed } = await runFfmpeg(
    {
      mount: [new File([file], name)],
      probe,
      args: (info) => [
        '-i',
        input,
        '-map',
        '0:a:0',
        '-vn',
        '-f',
        'f32le',
        '-acodec',
        'pcm_f32le',
        '-ar',
        String(info.sampleRate),
        '-ac',
        String(info.channels),
        '/out.raw',
        // The album cover, when there is one ffmpeg can copy out as it is
        ...(COVER_TYPES[info.coverCodec]
          ? [
              '-map',
              '0:v:0',
              '-c',
              'copy',
              '-frames:v',
              '1',
              '-f',
              'image2',
              `/cover.${COVER_TYPES[info.coverCodec].ext}`,
            ]
          : []),
      ],
      output: '/out.raw',
      duration: (info) => info.duration,
      reading: true,
      extra: ['/cover.jpg', '/cover.png'],
    },
    (p) =>
      onProgress({ step: p.step === 'download' ? 'download' : 'decode', fraction: p.fraction }),
    signal,
  )
  const info = probed
  const floats = asFloats(data)
  if (floats.length > MAX_SAMPLES)
    throw new AudioEditError(tooLongMessage(info.sampleRate, info.channels))
  const channels = deinterleave(floats, info.channels)
  if (!channels[0].length) throw new AudioEditError(NO_SOUND)
  const pic = extra['/cover.jpg'] ?? extra['/cover.png']
  const cover =
    pic && pic.byteLength <= MAX_COVER_BYTES
      ? { data: pic, mime: extra['/cover.jpg'] ? 'image/jpeg' : 'image/png' }
      : null
  return {
    clip: makeClip(channels, info.sampleRate),
    format: ffmpegLabel(info),
    tags: info.tags,
    cover,
  }
}
