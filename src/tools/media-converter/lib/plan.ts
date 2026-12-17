import type { MediaInfo } from './probe'

/** One ffmpeg run, built from a mode's settings and what the file holds */
export interface Plan {
  /** Arguments after the input; `input` options (like -ss) go before -i */
  input: string[]
  args: string[]
  ext: string
  mime: string
  /** Expected length of the result in seconds, for the progress bar (0 = unknown) */
  duration: number
  /** Copied the video without re-encoding */
  copied?: boolean
}

export class PlanError extends Error {}

export interface PlanContext {
  /** The multithreaded engine is running */
  threaded: boolean
}

export type Planner<O> = (options: O, info: MediaInfo, ctx: PlanContext) => Plan

/** Encoders that need a thread count set by hand on the multithreaded build (the default crashes) */
export function x264(ctx: PlanContext, preset: string, crf: number): string[] {
  return [
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    String(crf),
    ...(ctx.threaded ? ['-x264-params', 'threads=4'] : []),
  ]
}

export function x265(ctx: PlanContext, preset: string, crf: number): string[] {
  return [
    '-c:v',
    'libx265',
    '-preset',
    preset,
    '-crf',
    String(crf),
    '-x265-params',
    ctx.threaded ? 'pools=4:log-level=error' : 'pools=none:log-level=error',
  ]
}

/** VP8 for WebM (VP9 crashes in ffmpeg.wasm). Its CRF needs a bitrate ceiling. */
export function vp8(ctx: PlanContext, crf: number, maxBitrate: number, cpuUsed = 8): string[] {
  return [
    '-c:v',
    'libvpx',
    '-deadline',
    'realtime',
    '-cpu-used',
    String(cpuUsed),
    '-crf',
    String(crf),
    '-b:v',
    `${Math.round(maxBitrate / 1000)}k`,
    ...(ctx.threaded ? ['-threads', '4'] : []),
  ]
}

/** Width × height that fits a box of `max` on its short side, keeping the shape */
export function fitShortSide(w: number, h: number, max: number): { w: number; h: number } | null {
  if (!w || !h || Math.min(w, h) <= max) return null
  const k = max / Math.min(w, h)
  return { w: even(w * k), h: even(h * k) }
}

/** Width that fits `max`, keeping the shape */
export function fitWidth(w: number, h: number, max: number): { w: number; h: number } | null {
  if (!w || !h || w <= max) return null
  return { w: even(max), h: even((h * max) / w) }
}

export function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

/** H.264 and friends need even sizes */
export const EVEN_SIZE = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'
