import type { MediaInfo } from './probe'
import { EVEN_SIZE, fitWidth, PlanError, vp8, x264, type Plan, type PlanContext } from './plan'
import { ffTime, trimFromLength, trimmedLength } from './time'

// ---- Video to GIF ----

export interface ToGifOptions {
  format: 'gif' | 'webp'
  start: string
  length: string
  /** Widest the animation may be, 0 = keep */
  width: 0 | 320 | 480 | 640 | 800
  fps: 10 | 15 | 20 | 25
  // Advanced
  colors: number
  dither: 'smooth' | 'pattern' | 'none'
  /** WebP quality, 1-100 */
  webpQuality: number
  loop: 'forever' | 'once' | 'count'
  loopCount: number
  speed: number
  direction: 'forward' | 'reverse' | 'boomerang'
}

export const DEFAULT_TO_GIF: ToGifOptions = {
  format: 'gif',
  start: '',
  length: '',
  width: 480,
  fps: 15,
  colors: 256,
  dither: 'smooth',
  webpQuality: 75,
  loop: 'forever',
  loopCount: 3,
  speed: 1,
  direction: 'forward',
}

export function countToGifAdvanced(o: ToGifOptions): number {
  return [
    o.format === 'gif' && (o.colors !== 256 || o.dither !== 'smooth'),
    o.format === 'webp' && o.webpQuality !== 75,
    o.loop !== 'forever',
    o.speed !== 1,
    o.direction !== 'forward',
  ].filter(Boolean).length
}

export function checkToGif(o: ToGifOptions): string | null {
  const trim = trimFromLength(o.start, o.length)
  return 'error' in trim ? trim.error : null
}

const DITHER = { smooth: 'sierra2_4a', pattern: 'bayer:bayer_scale=3', none: 'none' }

/** A long GIF gets very big: warn past this many seconds */
export const LONG_GIF = 30

export function planToGif(o: ToGifOptions, info: MediaInfo): Plan {
  const v = info.video
  if (!v) throw new PlanError('This file has no video in it. Use Convert audio for sound files.')
  const trim = trimFromLength(o.start, o.length)
  if ('error' in trim) throw new PlanError(trim.error)
  if (info.duration && trim.start >= info.duration)
    throw new PlanError('The start is after the end of this video. Pick an earlier start.')
  const length = trimmedLength(trim, info.duration)

  const chain: string[] = []
  if (o.speed !== 1) chain.push(`setpts=PTS/${o.speed}`)
  chain.push(`fps=${o.fps}`)
  const box = o.width ? fitWidth(v.width, v.height, o.width) : null
  if (box) chain.push(`scale=${box.w}:-1:flags=lanczos`)
  if (o.direction === 'reverse') chain.push('reverse')
  let graph = `[0:v]${chain.join(',')}`
  if (o.direction === 'boomerang')
    graph += `,split[fw][bw];[bw]reverse[rv];[fw][rv]concat=n=2:v=1:a=0`

  const args: string[] = []
  if (o.format === 'gif') {
    graph +=
      `,split[a][b];[a]palettegen=max_colors=${o.colors}:stats_mode=diff[p];` +
      `[b][p]paletteuse=dither=${DITHER[o.dither]}:diff_mode=rectangle`
    args.push('-filter_complex', graph, '-loop', loopGif(o))
  } else {
    args.push(
      '-filter_complex',
      graph,
      '-c:v',
      'libwebp',
      '-quality',
      String(o.webpQuality),
      '-compression_level',
      '4',
      '-loop',
      loopWebp(o),
    )
  }
  args.push('-an')

  return {
    input: [
      ...(trim.start > 0 ? ['-ss', ffTime(trim.start)] : []),
      ...(trim.length !== null ? ['-t', ffTime(trim.length)] : []),
    ],
    args,
    ext: o.format,
    mime: o.format === 'gif' ? 'image/gif' : 'image/webp',
    duration: (length / o.speed) * (o.direction === 'boomerang' ? 2 : 1),
  }
}

/** GIF: 0 = forever, -1 = play once, n = repeat n more times */
function loopGif(o: ToGifOptions): string {
  if (o.loop === 'forever') return '0'
  if (o.loop === 'once') return '-1'
  return String(Math.max(1, o.loopCount - 1))
}

/** WebP: 0 = forever, n = play n times */
function loopWebp(o: ToGifOptions): string {
  if (o.loop === 'forever') return '0'
  if (o.loop === 'once') return '1'
  return String(Math.max(1, o.loopCount))
}

// ---- GIF to video ----

export type FromGifQuality = 'high' | 'balanced' | 'small'

export interface FromGifOptions {
  format: 'mp4' | 'webm'
  quality: FromGifQuality
  // Advanced
  /** How many times the animation plays in the video */
  plays: number
  /** Fills see-through parts; MP4 can't keep them */
  background: string
  keepTransparency: boolean
  width: 0 | 480 | 720 | 1080
  speed: number
}

export const DEFAULT_FROM_GIF: FromGifOptions = {
  format: 'mp4',
  quality: 'high',
  plays: 1,
  background: '#ffffff',
  keepTransparency: false,
  width: 0,
  speed: 1,
}

export function countFromGifAdvanced(o: FromGifOptions): number {
  return [
    o.plays !== 1,
    o.background.toLowerCase() !== '#ffffff',
    o.format === 'webm' && o.keepTransparency,
    o.width !== 0,
    o.speed !== 1,
  ].filter(Boolean).length
}

const GIF_CRF = { high: 18, balanced: 23, small: 28 }
const GIF_VP8 = { high: 6, balanced: 12, small: 24 }

export function planFromGif(o: FromGifOptions, info: MediaInfo, ctx: PlanContext): Plan {
  const v = info.video
  if (!v)
    throw new PlanError(
      "This GIF couldn't be read. Check that it opens in your browser; it may be damaged.",
    )
  const alpha = o.format === 'webm' && o.keepTransparency
  const chain: string[] = []
  if (o.speed !== 1) chain.push(`setpts=PTS/${o.speed}`)
  const box = o.width ? fitWidth(v.width, v.height, o.width) : null
  if (box) chain.push(`scale=${box.w}:-2:flags=lanczos`)
  chain.push(EVEN_SIZE)
  let graph: string
  if (alpha) graph = `[0:v]${chain.join(',')},format=yuva420p`
  else {
    // Paint the background, then the animation on top
    const colour = /^#[0-9a-f]{6}$/i.test(o.background) ? o.background : '#ffffff'
    graph =
      `[0:v]${chain.join(',')},format=yuva420p,split[fg][bgsrc];` +
      `[bgsrc]drawbox=c=${colour}@1:replace=1:t=fill[bg];[bg][fg]overlay=format=auto,format=yuv420p`
  }

  const args = ['-filter_complex', graph]
  if (o.format === 'mp4') {
    args.push(...x264(ctx, 'veryfast', GIF_CRF[o.quality]), '-movflags', '+faststart')
  } else {
    const w = box?.w ?? v.width
    const h = box?.h ?? v.height
    args.push(...vp8(ctx, GIF_VP8[o.quality], Math.max(500_000, w * h * 30 * 0.15), 6))
    if (alpha) args.push('-auto-alt-ref', '0')
  }
  args.push('-an')
  const plays = Math.min(50, Math.max(1, Math.round(o.plays)))
  return {
    input: plays > 1 ? ['-stream_loop', String(plays - 1)] : [],
    args,
    ext: o.format,
    mime: o.format === 'mp4' ? 'video/mp4' : 'video/webm',
    duration: (info.duration * plays) / o.speed,
  }
}
