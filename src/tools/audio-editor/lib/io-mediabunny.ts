/**
 * Reading files with Mediabunny: details, tags and cover, and decoding the
 * sound with the browser's WebCodecs decoder (PCM in WAV is decoded by
 * Mediabunny itself). Loaded only when a file is opened.
 */
import {
  ALL_FORMATS,
  AudioSampleSink,
  BlobSource,
  Input,
  type InputAudioTrack,
  type MetadataTags,
} from 'mediabunny'
import { AudioEditError, makeClip, MAX_SAMPLES, type Clip } from './clip'
import { cleanTags, tooLongMessage, type Cover, type OpenProgress, type Tags } from './decode'
import { CancelledError } from './io-ffmpeg'

export interface MbProbe {
  /** e.g. "MP3", "M4A (AAC)", "WebM video (Opus)" */
  format: string
  tags: Tags
  cover: Cover | null
  /** The file has tracks, but none of them is sound */
  noAudio: boolean
  /** From the file's header; 0 when unknown */
  sampleRate: number
  channels: number
  /** Seconds, 0 when unknown */
  duration: number
  /** This browser can decode the sound track */
  canDecode: boolean
  decode: (onProgress: (p: OpenProgress) => void, signal: AbortSignal) => Promise<Clip>
  dispose: () => void
}

const CODEC_LABELS: Record<string, string> = {
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  truehd: 'TrueHD',
  ulaw: 'µ-law',
  alaw: 'A-law',
}

/** A short name for the file: container, codec, and whether it's a video */
export function mbLabel(
  container: string,
  codec: string | null,
  hasVideo: boolean,
  fileName: string,
): string {
  const c = codec ? (CODEC_LABELS[codec] ?? (codec.startsWith('pcm') ? 'PCM' : codec)) : '?'
  const ext = /\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1]?.toLowerCase() ?? ''
  switch (container) {
    case 'MP3':
      return 'MP3'
    case 'WAVE':
      return 'WAV'
    case 'FLAC':
      return 'FLAC'
    case 'ADTS':
      return 'AAC'
    case 'Ogg':
      return codec === 'opus' ? 'Opus' : `OGG (${c})`
    case 'MP4':
      if (hasVideo) return `MP4 video (${c})`
      return ext === 'm4b' ? `M4B audiobook (${c})` : `M4A (${c})`
    case 'QuickTime File Format':
      return hasVideo ? `MOV video (${c})` : `M4A (${c})`
    case 'WebM':
      return hasVideo ? `WebM video (${c})` : `WebM (${c})`
    case 'Matroska':
      return hasVideo ? `MKV video (${c})` : `MKA (${c})`
    case 'MPEG Transport Stream':
      return hasVideo ? `MPEG-TS video (${c})` : `MPEG-TS (${c})`
    default:
      return hasVideo ? `${container} video (${c})` : c
  }
}

/** Mediabunny's tags → ours, and the front cover (or the first picture) */
export function mapTags(t: MetadataTags): { tags: Tags; cover: Cover | null } {
  const year = t.date && !Number.isNaN(t.date.getTime()) ? String(t.date.getUTCFullYear()) : ''
  const track = t.trackNumber
    ? t.tracksTotal
      ? `${t.trackNumber}/${t.tracksTotal}`
      : String(t.trackNumber)
    : ''
  // ffmpeg writes MP3 comments as a TXXX "comment" frame rather than COMM
  const txxx = t.raw?.TXXX
  const extraComment =
    txxx && typeof txxx === 'object' && !(txxx instanceof Uint8Array) && !Array.isArray(txxx)
      ? Object.entries(txxx as Record<string, unknown>).find(
          ([k, v]) => /^(comment|description)$/i.test(k) && typeof v === 'string',
        )?.[1]
      : undefined
  const images = t.images ?? []
  const pic = images.find((i) => i.kind === 'coverFront') ?? images[0]
  return {
    tags: cleanTags({
      title: t.title,
      artist: t.artist,
      album: t.album,
      albumArtist: t.albumArtist,
      year,
      genre: t.genre,
      track,
      comment: t.comment ?? t.description ?? (extraComment as string | undefined),
    }),
    cover: pic?.data?.byteLength
      ? { data: pic.data, mime: pic.mimeType || sniffImage(pic.data) }
      : null,
  }
}

/** The picture type from its first bytes, for covers without one */
function sniffImage(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif'
  return 'application/octet-stream'
}

/** Read the file's details, or null when Mediabunny can't read this kind of file */
export async function probe(file: File): Promise<MbProbe | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    if (!(await input.canRead())) {
      input.dispose()
      return null
    }
    const [format, tracks] = await Promise.all([input.getFormat(), input.getTracks()])
    const track = await input.getPrimaryAudioTrack()
    const hasVideo = tracks.some((t) => t.isVideoTrack())
    const meta = await input.getMetadataTags().catch(() => ({}) as MetadataTags)
    const { tags, cover } = mapTags(meta)
    if (!track) {
      input.dispose()
      // A file Mediabunny read with no tracks at all may just be one it half understands
      if (!tracks.length) return null
      return {
        format: mbLabel(format.name, null, hasVideo, file.name),
        tags,
        cover,
        noAudio: true,
        sampleRate: 0,
        channels: 0,
        duration: 0,
        canDecode: false,
        decode: () => Promise.reject(new Error('No sound')),
        dispose: () => {},
      }
    }
    const [codec, sampleRate, channels, canDecode] = await Promise.all([
      track.getCodec(),
      track.getSampleRate(),
      track.getNumberOfChannels(),
      track.canDecode().catch(() => false),
    ])
    const duration =
      (await track.getDurationFromMetadata().catch(() => null)) ??
      (await track.computeDuration().catch(() => 0))
    return {
      format: mbLabel(format.name, codec, hasVideo, file.name),
      tags,
      cover,
      noAudio: false,
      sampleRate,
      channels,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      canDecode,
      decode: async (onProgress, signal) => {
        // The exact end (after edit lists that cut encoder padding), to stop there
        const end = await track.computeDuration().catch(() => 0)
        return decodeTrack(track, end > 0 ? end : duration, onProgress, signal)
      },
      dispose: () => input.dispose(),
    }
  } catch (e) {
    input.dispose()
    console.info("Mediabunny couldn't read this file", e)
    return null
  }
}

/**
 * Decode every sample of the track at its own rate, one after another (parts
 * before time 0, like encoder priming, are skipped). Channel arrays start at
 * the expected size and grow if the file was longer than it said.
 */
async function decodeTrack(
  track: InputAudioTrack,
  duration: number,
  onProgress: (p: OpenProgress) => void,
  signal: AbortSignal,
): Promise<Clip> {
  const sink = new AudioSampleSink(track)
  let channels: Float32Array[] = []
  let rate = 0
  let count = 0
  let pos = 0
  let lastReport = 0
  let endFrame = Infinity
  for await (const sample of sink.samples()) {
    try {
      if (signal.aborted) throw new CancelledError()
      if (!rate) {
        // The decoder's rate wins over the header's (HE-AAC doubles it, for one)
        rate = sample.sampleRate
        count = sample.numberOfChannels
        if (!rate || !count) throw new Error('Empty sample')
        const expected = Math.ceil((duration > 0 ? duration : 60) * rate) + rate
        if (expected * count > MAX_SAMPLES && duration > 0)
          throw new AudioEditError(tooLongMessage(rate, count))
        const size = Math.min(expected, Math.floor(MAX_SAMPLES / count))
        channels = Array.from({ length: count }, () => new Float32Array(size))
        if (duration > 0) endFrame = Math.round(duration * rate)
      } else if (sample.sampleRate !== rate || sample.numberOfChannels !== count) {
        throw new Error('The sound changes rate or channels part way')
      }
      const frames = sample.numberOfFrames
      // Skip what plays before 0 (encoder priming) and after the end (padding)
      const skip = sample.timestamp < 0 ? Math.min(frames, Math.round(-sample.timestamp * rate)) : 0
      const take = Math.min(frames - skip, endFrame - pos)
      if (take <= 0) continue
      if (pos + take > channels[0].length) {
        if ((pos + take) * count > MAX_SAMPLES)
          throw new AudioEditError(tooLongMessage(rate, count))
        const size = Math.min(
          Math.max(pos + take, Math.ceil(channels[0].length * 1.5)),
          Math.floor(MAX_SAMPLES / count),
        )
        channels = channels.map((ch) => {
          const bigger = new Float32Array(size)
          bigger.set(ch.subarray(0, pos))
          return bigger
        })
      }
      for (let c = 0; c < count; c++)
        sample.copyTo(channels[c].subarray(pos, pos + take), {
          planeIndex: c,
          format: 'f32-planar',
          frameOffset: skip,
          frameCount: take,
        })
      pos += take
      const now = Date.now()
      if (duration > 0 && now - lastReport > 100) {
        lastReport = now
        onProgress({ step: 'decode', fraction: Math.min(0.99, sample.timestamp / duration) })
      }
    } finally {
      sample.close()
    }
  }
  if (signal.aborted) throw new CancelledError()
  if (!pos) throw new Error('No sound decoded')
  onProgress({ step: 'decode', fraction: 1 })
  // Trim the spare room: a view when it's small, else a copy so the big arrays can be freed
  const small = channels[0].length - pos <= 2 * rate
  return makeClip(
    channels.map((ch) => (ch.length === pos ? ch : small ? ch.subarray(0, pos) : ch.slice(0, pos))),
    rate,
  )
}
