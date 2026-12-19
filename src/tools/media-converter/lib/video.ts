import type { MediaInfo } from './probe'
import {
  EVEN_SIZE,
  fitShortSide,
  PlanError,
  vp8,
  x264,
  x265,
  type FastPlan,
  type FastVideoCodec,
  type Plan,
  type PlanContext,
} from './plan'
import { ffTime, trimFromText, trimmedLength } from './time'

export type VideoFormat = 'mp4' | 'webm' | 'mkv' | 'mov'
export type VideoQuality = 'original' | 'high' | 'balanced' | 'small'

export interface VideoOptions {
  format: VideoFormat
  quality: VideoQuality
  /** Largest short side in pixels, 0 = keep */
  size: 0 | 2160 | 1080 | 720 | 480 | 360
  // Advanced
  start: string
  end: string
  codec: 'h264' | 'h265'
  speed: 'faster' | 'balanced' | 'smaller'
  fps: 0 | 60 | 30 | 24 | 15
  audio: 'keep' | 'remove'
  rotate: 0 | 90 | 180 | 270
  flip: boolean
  stripMetadata: boolean
  /** Use the browser's own encoder (WebCodecs) when it can do the job */
  hardware: boolean
}

export const DEFAULT_VIDEO: VideoOptions = {
  format: 'mp4',
  quality: 'original',
  size: 0,
  start: '',
  end: '',
  codec: 'h264',
  speed: 'balanced',
  fps: 0,
  audio: 'keep',
  rotate: 0,
  flip: false,
  stripMetadata: false,
  hardware: true,
}

export const VIDEO_TYPES: Record<VideoFormat, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
}

export function countVideoAdvanced(o: VideoOptions): number {
  return [
    o.start.trim() !== '' || o.end.trim() !== '',
    o.codec !== 'h264' && o.format !== 'webm',
    o.speed !== 'balanced',
    o.fps !== 0,
    o.audio !== 'keep',
    o.rotate !== 0,
    o.flip,
    o.stripMetadata,
    !o.hardware,
  ].filter(Boolean).length
}

/** Settings that can't work, before any file is touched */
export function checkVideo(o: VideoOptions): string | null {
  const trim = trimFromText(o.start, o.end)
  return 'error' in trim ? trim.error : null
}

const CRF = {
  h264: { original: 18, high: 20, balanced: 23, small: 28 },
  h265: { original: 22, high: 24, balanced: 27, small: 31 },
  vp8: { original: 6, high: 8, balanced: 12, small: 24 },
}
/** Bits per pixel per frame, the ceiling VP8 needs */
const VP8_BPP = { original: 0.2, high: 0.15, balanced: 0.1, small: 0.06 }
const AUDIO_KBPS = { original: 192, high: 192, balanced: 128, small: 96 }
const X264_PRESET = { faster: 'ultrafast', balanced: 'veryfast', smaller: 'medium' }
const X265_PRESET = { faster: 'ultrafast', balanced: 'superfast', smaller: 'fast' }
const VP8_CPU = { faster: 8, balanced: 6, smaller: 3 }

/** Codecs each container can hold as they are */
const COPY_VIDEO: Record<VideoFormat, string[]> = {
  mp4: ['h264', 'hevc', 'av1'],
  mov: ['h264', 'hevc'],
  mkv: ['h264', 'hevc', 'vp8', 'vp9', 'av1', 'mpeg4'],
  webm: ['vp8', 'vp9', 'av1'],
}
const COPY_AUDIO: Record<VideoFormat, string[]> = {
  mp4: ['aac', 'mp3', 'ac3', 'eac3', 'opus', 'alac', 'flac'],
  mov: ['aac', 'mp3', 'ac3', 'alac', 'pcm_s16le'],
  mkv: ['aac', 'mp3', 'ac3', 'eac3', 'opus', 'vorbis', 'flac', 'alac', 'pcm_s16le', 'dts'],
  webm: ['opus', 'vorbis'],
}

export function planVideo(o: VideoOptions, info: MediaInfo, ctx: PlanContext): Plan {
  const v = info.video
  if (!v) throw new PlanError('This file has no video in it. Use Convert audio for sound files.')
  const trim = trimFromText(o.start, o.end)
  if ('error' in trim) throw new PlanError(trim.error)
  if (info.duration && trim.start >= info.duration)
    throw new PlanError(
      'The start is after the end of this video. Pick an earlier start in Advanced.',
    )
  const length = trimmedLength(trim, info.duration)

  // Picture changes
  const filters: string[] = []
  const box = o.size ? fitShortSide(v.width, v.height, o.size) : null
  if (o.rotate === 90) filters.push('transpose=1')
  if (o.rotate === 180) filters.push('hflip,vflip')
  if (o.rotate === 270) filters.push('transpose=2')
  if (o.flip) filters.push('hflip')
  if (box) {
    const sideways = o.rotate === 90 || o.rotate === 270
    filters.push(`scale=${sideways ? box.h : box.w}:${sideways ? box.w : box.h}`)
  }
  if (o.fps && v.fps > o.fps + 0.5) filters.push(`fps=${o.fps}`)

  const trimmed = trim.start > 0 || trim.length !== null
  const codec = o.format === 'webm' ? 'vp8' : o.codec
  const sameCodec =
    o.format === 'webm'
      ? COPY_VIDEO.webm.includes(v.codec)
      : v.codec === (codec === 'h265' ? 'hevc' : 'h264') && COPY_VIDEO[o.format].includes(v.codec)
  const copyVideo = o.quality === 'original' && sameCodec && !filters.length && !trimmed

  const args: string[] = ['-map', '0:v:0']
  const a = info.audio
  if (o.audio === 'keep' && a) args.push('-map', '0:a:0')

  if (copyVideo) args.push('-c:v', 'copy')
  else {
    const vf = [...filters, EVEN_SIZE]
    args.push('-vf', vf.join(','))
    if (codec === 'h264')
      args.push(...x264(ctx, X264_PRESET[o.speed], CRF.h264[o.quality]), '-pix_fmt', 'yuv420p')
    else if (codec === 'h265')
      args.push(
        ...x265(ctx, X265_PRESET[o.speed], CRF.h265[o.quality]),
        '-pix_fmt',
        'yuv420p',
        // Apple's players only open H.265 tagged this way
        ...(o.format === 'mp4' || o.format === 'mov' ? ['-tag:v', 'hvc1'] : []),
      )
    else {
      const w = box?.w ?? v.width
      const h = box?.h ?? v.height
      const fps = Math.min(o.fps || v.fps || 30, v.fps || 30)
      const ceiling = Math.max(500_000, w * h * fps * VP8_BPP[o.quality])
      args.push(...vp8(ctx, CRF.vp8[o.quality], ceiling, VP8_CPU[o.speed]), '-pix_fmt', 'yuv420p')
    }
  }

  if (o.audio === 'keep' && a) {
    const copyAudio = o.quality === 'original' && !trimmed && COPY_AUDIO[o.format].includes(a.codec)
    if (copyAudio) args.push('-c:a', 'copy')
    else if (o.format === 'webm')
      // Complexity 5+ on stereo crashes the tab in this ffmpeg.wasm build
      args.push(
        '-c:a',
        'libopus',
        '-b:a',
        `${AUDIO_KBPS[o.quality] - 32}k`,
        '-compression_level',
        '4',
      )
    else args.push('-c:a', 'aac', '-b:a', `${AUDIO_KBPS[o.quality]}k`)
  } else args.push('-an')

  // Subtitles and data tracks are left out: most containers can't hold them as they are
  args.push('-sn', '-dn')
  if (o.stripMetadata) args.push('-map_metadata', '-1', '-map_chapters', '-1')
  if (o.format === 'mp4' || o.format === 'mov') args.push('-movflags', '+faststart')

  return {
    input: trimmed
      ? [
          ...(trim.start > 0 ? ['-ss', ffTime(trim.start)] : []),
          ...(trim.length !== null ? ['-t', ffTime(trim.length)] : []),
        ]
      : [],
    args,
    ext: o.format,
    mime: VIDEO_TYPES[o.format],
    duration: length,
    copied: copyVideo,
  }
}

function evenDown(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2)
}

/** WebCodecs quality (0-1) for each level, close to the CRF ffmpeg uses */
const FAST_QUALITY = { original: 0.88, high: 0.76, balanced: 0.64, small: 0.44 }

/**
 * The same conversion for the browser's own encoders, or null when only
 * ffmpeg can do it with these settings. Throws PlanError like planVideo.
 */
export function fastVideo(o: VideoOptions, info: MediaInfo): FastPlan | null {
  // "Slower, smaller file" asks for ffmpeg's thorough encoders
  if (!o.hardware || o.speed === 'smaller') return null
  // Checks the settings and the file, and says what gets copied
  const plan = planVideo(o, info, { threaded: false })
  const v = info.video!
  const trim = trimFromText(o.start, o.end)
  if ('error' in trim) return null
  const trimmed = trim.start > 0 || trim.length !== null

  let video: FastPlan['video']
  if (plan.copied) video = { copy: true }
  else {
    const sideways = o.rotate === 90 || o.rotate === 270
    const box = o.size ? fitShortSide(v.width, v.height, o.size) : null
    const w = box?.w ?? v.width
    const h = box?.h ?? v.height
    if (!w || !h) return null
    const codecs: FastVideoCodec[] =
      o.format === 'webm' ? ['vp9', 'vp8'] : o.codec === 'h265' ? ['hevc'] : ['avc']
    video = {
      copy: false,
      codecs,
      // H.264 and friends need even sizes (rounded down, like EVEN_SIZE)
      width: evenDown(sideways ? h : w),
      height: evenDown(sideways ? w : h),
      rotate: o.rotate,
      flip: o.flip,
      frameRate: o.fps && v.fps > o.fps + 0.5 ? o.fps : 0,
      quality: FAST_QUALITY[o.quality],
    }
  }

  let audio: FastPlan['audio'] = 'drop'
  const a = info.audio
  if (o.audio === 'keep' && a) {
    audio =
      o.quality === 'original' && !trimmed && COPY_AUDIO[o.format].includes(a.codec)
        ? { copy: true }
        : o.format === 'webm'
          ? { copy: false, codec: 'opus', bitrate: (AUDIO_KBPS[o.quality] - 32) * 1000 }
          : { copy: false, codec: 'aac', bitrate: AUDIO_KBPS[o.quality] * 1000 }
  }

  return {
    container: o.format,
    video,
    audio,
    trim: trimmed
      ? { start: trim.start, ...(trim.length !== null ? { end: trim.start + trim.length } : {}) }
      : null,
    stripMetadata: o.stripMetadata,
    ext: plan.ext,
    mime: plan.mime,
    duration: plan.duration,
  }
}
