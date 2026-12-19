/**
 * The fast way: the browser's own encoders and decoders (WebCodecs), driven by
 * Mediabunny. Chrome, Edge, Opera and other Chromium browsers run them on the
 * graphics chip where they can, which is many times faster than ffmpeg.wasm.
 *
 * Only some jobs fit (see FastPlan). When a file, a codec or a setting doesn't,
 * these functions return null or throw, and lib/job.ts uses ffmpeg instead.
 */
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  canEncodeAudio,
  canEncodeVideo,
  Conversion,
  type ConversionAudioOptions,
  type ConversionVideoOptions,
  Input,
  type InputAudioTrack,
  type InputVideoTrack,
  MkvOutputFormat,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  type OutputFormat,
  Quality,
  WebMOutputFormat,
} from 'mediabunny'
import type { FastAudio, FastPlan, FastVideo } from './plan'
import type { MediaInfo } from './probe'

/** Mediabunny's codec names → ffprobe's, which the planners use */
const CODEC_NAMES: Record<string, string> = { avc: 'h264', 'pcm-s16': 'pcm_s16le' }

/** No progress for this long means the browser's encoder is stuck */
const STUCK_MS = 30_000

export interface FastSource {
  input: Input
  info: MediaInfo
  video: InputVideoTrack | null
  audio: InputAudioTrack | null
  dispose: () => void
}

/** Read the file's details, or null if Mediabunny can't read this kind of file (AVI, WMV…) */
export async function openFast(file: File): Promise<FastSource | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    if (!(await input.canRead())) {
      input.dispose()
      return null
    }
    const format = await input.getFormat()
    const [video, audio] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
    ])
    const [duration, vInfo, aInfo] = await Promise.all([
      input.computeDuration(),
      video ? videoInfo(video) : undefined,
      audio ? audioInfo(audio) : undefined,
    ])
    return {
      input,
      info: {
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
        container: format.name,
        video: vInfo,
        audio: aInfo,
        cover: false,
      },
      video,
      audio,
      dispose: () => input.dispose(),
    }
  } catch (e) {
    input.dispose()
    console.warn("WebCodecs couldn't read this file; using ffmpeg", e)
    return null
  }
}

async function videoInfo(track: InputVideoTrack): Promise<MediaInfo['video']> {
  const [codec, width, height, stats, alpha] = await Promise.all([
    track.getCodec(),
    track.getDisplayWidth(),
    track.getDisplayHeight(),
    track.computePacketStats(120),
    track.canBeTransparent(),
  ])
  return {
    codec: codec ? (CODEC_NAMES[codec] ?? codec) : '',
    width,
    height,
    fps:
      stats.averagePacketRate > 0 && stats.averagePacketRate < 1000 ? stats.averagePacketRate : 0,
    alpha,
  }
}

async function audioInfo(track: InputAudioTrack): Promise<MediaInfo['audio']> {
  const [codec, channels, sampleRate] = await Promise.all([
    track.getCodec(),
    track.getNumberOfChannels(),
    track.getSampleRate(),
  ])
  return { codec: codec ? (CODEC_NAMES[codec] ?? codec) : '', channels, sampleRate }
}

function outputFormat(container: FastPlan['container']): OutputFormat {
  switch (container) {
    case 'mp4':
      return new Mp4OutputFormat({ fastStart: 'in-memory' })
    case 'mov':
      return new MovOutputFormat({ fastStart: 'in-memory' })
    case 'mkv':
      return new MkvOutputFormat()
    case 'webm':
      return new WebMOutputFormat()
  }
}

/** Not a failure: this browser or file can't take the fast way, so use ffmpeg */
export class NotFast extends Error {}

async function videoOptions(
  plan: FastVideo | 'drop',
  track: InputVideoTrack | null,
): Promise<ConversionVideoOptions> {
  if (plan === 'drop' || !track) return { discard: true }
  if (plan.copy) return {}
  if (!(await track.canDecode())) throw new NotFast("This browser can't decode the video")
  const quality = new Quality(plan.quality)
  let codec: (typeof plan.codecs)[number] | undefined
  for (const c of plan.codecs)
    if (
      await canEncodeVideo(c, {
        width: plan.width,
        height: plan.height,
        quality,
        ...(plan.frameRate ? { frameRate: plan.frameRate } : {}),
      })
    ) {
      codec = c
      break
    }
  if (!codec) throw new NotFast(`This browser can't encode ${plan.codecs.join(' or ')}`)
  return {
    codec,
    width: plan.width,
    height: plan.height,
    fit: 'fill',
    rotate: plan.rotate,
    flip: plan.flip,
    // Turn the picture itself, like ffmpeg does, rather than tagging the file
    allowTransformationMetadata: false,
    ...(plan.frameRate ? { frameRate: plan.frameRate } : {}),
    quality,
    forceTranscode: true,
  }
}

let aacRegistered = false

async function audioOptions(
  plan: FastAudio | 'drop',
  track: InputAudioTrack | null,
): Promise<ConversionAudioOptions> {
  if (plan === 'drop' || !track) return { discard: true }
  if (plan.copy) return {}
  if (!(await track.canDecode())) throw new NotFast("This browser can't decode the sound")
  const channels = Math.min(2, Math.max(1, track.numberOfChannels))
  // AAC encoders take 44.1 or 48 kHz; Opus always runs at 48 kHz
  const sampleRate =
    plan.codec === 'aac' && [44100, 48000].includes(track.sampleRate) ? track.sampleRate : 48000
  const quality = new Quality({ bitrate: plan.bitrate })
  const ask = { numberOfChannels: channels, sampleRate, quality }
  if (!(await canEncodeAudio(plan.codec, ask))) {
    // Chrome on Linux (and some other builds) has no AAC encoder: use a small WebAssembly one
    if (plan.codec !== 'aac' || aacRegistered) throw new NotFast(`No ${plan.codec} encoder`)
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
    registerAacEncoder()
    aacRegistered = true
    if (!(await canEncodeAudio('aac', ask))) throw new NotFast('No AAC encoder')
  }
  return {
    codec: plan.codec,
    numberOfChannels: channels,
    sampleRate,
    quality,
    forceTranscode: true,
  }
}

/**
 * Run the plan. Throws NotFast before starting when this browser can't; any
 * other error means it started and failed (lib/job.ts then tries ffmpeg).
 */
export async function runFast(
  source: FastSource,
  plan: FastPlan,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const [video, audio] = await Promise.all([
    videoOptions(plan.video, source.video),
    audioOptions(plan.audio, source.audio),
  ])
  const output = new Output({ format: outputFormat(plan.container), target: new BufferTarget() })
  const conversion = await Conversion.init({
    input: source.input,
    output,
    tracks: 'primary',
    video,
    audio,
    ...(plan.trim ? { trim: plan.trim } : {}),
    ...(plan.stripMetadata ? { tags: {} } : {}),
    showWarnings: false,
  })
  const lost = conversion.discardedTracks.find(
    (d) =>
      (d.track === source.video && plan.video !== 'drop') ||
      (d.track === source.audio && plan.audio !== 'drop'),
  )
  if (!conversion.isValid || lost)
    throw new NotFast(`Can't convert this way: ${lost?.reason ?? 'no usable tracks'}`)

  let last = Date.now()
  conversion.onProgress = (p) => {
    last = Date.now()
    onProgress(Math.min(0.99, p))
  }
  const cancel = () => void conversion.cancel()
  signal.addEventListener('abort', cancel)
  const timer = setInterval(() => {
    if (Date.now() - last > STUCK_MS) {
      clearInterval(timer)
      void conversion.cancel()
    }
  }, 5000)
  try {
    await conversion.execute()
  } finally {
    clearInterval(timer)
    signal.removeEventListener('abort', cancel)
  }
  const bytes = (output.target as BufferTarget).buffer
  if (!bytes?.byteLength) throw new Error('The browser made an empty file')
  onProgress(1)
  return new Blob([bytes], { type: plan.mime })
}
