/** What ffprobe says about a file, reduced to what the converter needs */

export interface VideoStream {
  codec: string
  /** As shown, after any rotation the file asks for */
  width: number
  height: number
  fps: number
  /** Has see-through pixels (GIF, PNG, VP8/VP9 with alpha…) */
  alpha: boolean
}

export interface AudioStream {
  codec: string
  channels: number
  sampleRate: number
}

export interface MediaInfo {
  /** Seconds; 0 when unknown */
  duration: number
  container: string
  video?: VideoStream
  audio?: AudioStream
  /** An album cover picture (MP3, M4A, FLAC) */
  cover: boolean
}

interface RawStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  pix_fmt?: string
  channels?: number
  sample_rate?: string
  duration?: string
  disposition?: { attached_pic?: number }
  tags?: { rotate?: string }
  side_data_list?: { rotation?: number }[]
}

interface RawProbe {
  streams?: RawStream[]
  format?: { duration?: string; format_name?: string }
}

function rate(text?: string): number {
  if (!text) return 0
  const [a, b] = text.split('/').map(Number)
  const r = b ? a / b : a
  return Number.isFinite(r) && r > 0 && r < 1000 ? r : 0
}

export function parseProbe(json: string): MediaInfo {
  const raw = JSON.parse(json) as RawProbe
  const streams = raw.streams ?? []
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = streams.find((s) => s.codec_type === 'audio')
  const cover = streams.some((s) => s.codec_type === 'video' && s.disposition?.attached_pic)
  let video: VideoStream | undefined
  if (v) {
    const turn = Number(
      v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0,
    )
    const sideways = Math.abs(turn) % 180 === 90
    const w = v.width ?? 0
    const h = v.height ?? 0
    video = {
      codec: v.codec_name ?? '',
      width: sideways ? h : w,
      height: sideways ? w : h,
      fps: rate(v.avg_frame_rate) || rate(v.r_frame_rate),
      alpha: /^(yuva|rgba|argb|bgra|abgr|ya|gbrap|pal8)/.test(v.pix_fmt ?? ''),
    }
  }
  const durations = [raw.format?.duration, v?.duration, a?.duration].map(Number)
  return {
    duration: durations.find((d) => Number.isFinite(d) && d > 0) ?? 0,
    container: raw.format?.format_name ?? '',
    video,
    audio: a
      ? {
          codec: a.codec_name ?? '',
          channels: a.channels ?? 0,
          sampleRate: Number(a.sample_rate) || 0,
        }
      : undefined,
    cover,
  }
}

/** Progress lines look like "frame=  120 … time=00:00:04.00 bitrate=…" */
export function logTime(line: string): number | null {
  const m = /time=\s*(-?)(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line)
  if (!m || m[1]) return null
  return Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4])
}
