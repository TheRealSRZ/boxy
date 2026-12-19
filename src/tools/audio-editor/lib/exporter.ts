/** Turning a Clip into a file */
import { AudioEditError, clipDuration, clipLength, makeClip, type Clip } from './clip'
import type { Cover, Tags } from './decode'
import { planExport, type ExportOptions } from './exportPlan'
import { asFloats, bytesToDownload, rawFile, runFfmpeg } from './io-ffmpeg'
import { deinterleave, encodeWav, interleave } from './wav'

export { CancelledError } from './io-ffmpeg'

export interface ExportProgress {
  step: 'download' | 'encode'
  /** 0..1, or null when unknown */
  fraction: number | null
}

/** Cover pictures ffmpeg can put in MP3, M4A and FLAC files */
const COVER_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' }

/**
 * The clip with 'mono' (all channels averaged) or 'stereo' (mono doubled; more
 * than two channels mixed down, even ones left and odd ones right) channels.
 * Channels that don't change are shared, not copied.
 */
export function changeChannels(c: Clip, mode: ExportOptions['channels']): Clip {
  const n = c.channels.length
  if (mode === 'original' || (mode === 'mono' && n === 1) || (mode === 'stereo' && n === 2))
    return c
  const len = clipLength(c)
  const mix = (from: readonly Float32Array[]): Float32Array => {
    if (from.length === 1) return from[0]
    const out = new Float32Array(len)
    for (const ch of from) for (let i = 0; i < len; i++) out[i] += ch[i]
    const k = 1 / from.length
    for (let i = 0; i < len; i++) out[i] *= k
    return out
  }
  if (mode === 'mono') return makeClip([mix(c.channels)], c.sampleRate)
  if (n === 1) return makeClip([c.channels[0], c.channels[0]], c.sampleRate)
  return makeClip(
    [mix(c.channels.filter((_, i) => i % 2 === 0)), mix(c.channels.filter((_, i) => i % 2 === 1))],
    c.sampleRate,
  )
}

/**
 * Encode one clip (the caller cuts out the selection or marker parts first).
 * WAV is written here; everything else goes through ffmpeg
 * (src/lib/ffmpegEngine.ts), downloading it first if needed. Throws
 * AudioEditError with a sentence for people, or CancelledError on abort.
 *
 * WAV: channels are changed in JavaScript; a different sample rate is made by
 * ffmpeg (as 32-bit floats) and then written here, so dither works the same.
 * WAV gets no tags or cover.
 */
export async function exportClip(
  clip: Clip,
  o: ExportOptions,
  tags: Tags,
  cover: Cover | null,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Blob> {
  if (!clipLength(clip))
    throw new AudioEditError("There's no sound to save. Select a longer part, then try again.")
  if (o.format === 'wav') {
    let c = changeChannels(clip, o.channels)
    if (o.sampleRate && o.sampleRate !== c.sampleRate)
      c = await resample(c, o.sampleRate, onProgress, signal)
    onProgress({ step: 'encode', fraction: null })
    const blob = encodeWav(c, o.bitDepth, o.dither)
    onProgress({ step: 'encode', fraction: 1 })
    return blob
  }

  const coverExt = cover ? COVER_EXT[cover.mime] : undefined
  const plan = planExport(
    o,
    {
      sampleRate: clip.sampleRate,
      channels: clip.channels.length,
      duration: clipDuration(clip),
      hasCover: Boolean(coverExt),
    },
    tags,
  )
  const coverPath = `/cover.${coverExt}`
  const output = `/out.${plan.ext}`
  const { data } = await runFfmpeg(
    {
      mount: [rawFile(interleave(clip))],
      write: plan.withCover && cover ? [{ path: coverPath, data: cover.data }] : [],
      args: () => [
        '-f',
        'f32le',
        '-ar',
        String(clip.sampleRate),
        '-ac',
        String(clip.channels.length),
        '-i',
        '/in/in.raw',
        ...(plan.withCover ? ['-i', coverPath] : []),
        ...plan.args,
        output,
      ],
      output,
      duration: clipDuration(clip),
    },
    onProgress,
    signal,
  )
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: plan.mime })
}

/** The clip at another sample rate, through ffmpeg's resampler (as floats, nothing lost) */
async function resample(
  c: Clip,
  rate: number,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Clip> {
  const channels = c.channels.length
  const { data } = await runFfmpeg(
    {
      mount: [rawFile(interleave(c))],
      args: () => [
        '-f',
        'f32le',
        '-ar',
        String(c.sampleRate),
        '-ac',
        String(channels),
        '-i',
        '/in/in.raw',
        '-f',
        'f32le',
        '-acodec',
        'pcm_f32le',
        '-ar',
        String(rate),
        '-ac',
        String(channels),
        '/out.raw',
      ],
      output: '/out.raw',
      duration: clipDuration(c),
    },
    onProgress,
    signal,
  )
  return makeClip(deinterleave(asFloats(data), channels), rate)
}

/** Bytes of ffmpeg still to download before a lossy export (0 when cached) */
export async function encoderDownloadSize(): Promise<number> {
  return bytesToDownload()
}
