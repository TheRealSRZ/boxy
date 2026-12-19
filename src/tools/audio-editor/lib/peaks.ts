// @ts-nocheck -- placeholder until this module is built; delete this line then
/**
 * Waveform drawing data: the lowest and highest sample in each block, at
 * several block sizes, so any zoom level draws quickly. Pure functions.
 */
import type { Clip } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface PeakLevel {
  /** Samples per block */
  block: number
  /** Per channel: [min0, max0, min1, max1, …] */
  data: Float32Array[]
}

export interface Peaks {
  /** Finest first */
  levels: PeakLevel[]
  length: number
  channels: number
}

export function buildPeaks(c: Clip): Peaks {
  return todo()
}

/**
 * Min/max of channel `ch` for `pixels` columns starting at sample `start`,
 * `samplesPerPixel` apart: [min, max] pairs. Uses the raw clip when zoomed
 * in further than the finest level.
 */
export function peaksForView(
  c: Clip,
  peaks: Peaks,
  ch: number,
  start: number,
  samplesPerPixel: number,
  pixels: number,
): Float32Array {
  return todo()
}
