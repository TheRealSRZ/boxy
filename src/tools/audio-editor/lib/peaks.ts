/**
 * Waveform drawing data: the lowest and highest sample in each block, at
 * several block sizes, so any zoom level draws quickly. Pure functions.
 */
import type { Clip } from './clip'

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

/** Samples per block in the finest level */
export const BASE_BLOCK = 256
/** Each level's blocks hold this many blocks of the level below */
export const LEVEL_FACTOR = 4
/** Stop adding coarser levels once a level has at most this many blocks */
const COARSEST_BLOCKS = 2048

/*
 * Edits share the channels they don't change (same Float32Array), so the
 * levels of a channel are kept per array and reused by the next clip. Arrays
 * are never written after a clip is made, so a cached result stays right.
 */
const cache = new WeakMap<Float32Array, Float32Array[]>()

/** The [min, max] pairs of every level for one channel, finest first */
function channelLevels(ch: Float32Array): Float32Array[] {
  const hit = cache.get(ch)
  if (hit) return hit
  const n = ch.length
  const levels: Float32Array[] = []

  // The finest level, in one pass over the samples
  const blocks = Math.ceil(n / BASE_BLOCK)
  const base = new Float32Array(blocks * 2)
  for (let b = 0, i = 0; b < blocks; b++) {
    const end = Math.min(n, i + BASE_BLOCK)
    let lo = ch[i]
    let hi = lo
    for (i++; i < end; i++) {
      const v = ch[i]
      if (v < lo) lo = v
      else if (v > hi) hi = v
    }
    base[b * 2] = lo
    base[b * 2 + 1] = hi
  }
  levels.push(base)

  // Each coarser level from the one below it (a few hundred times fewer values)
  let prev = base
  let prevBlocks = blocks
  while (prevBlocks > COARSEST_BLOCKS) {
    const count = Math.ceil(prevBlocks / LEVEL_FACTOR)
    const next = new Float32Array(count * 2)
    for (let b = 0; b < count; b++) {
      const from = b * LEVEL_FACTOR
      const to = Math.min(prevBlocks, from + LEVEL_FACTOR)
      let lo = prev[from * 2]
      let hi = prev[from * 2 + 1]
      for (let k = from + 1; k < to; k++) {
        const a = prev[k * 2]
        const z = prev[k * 2 + 1]
        if (a < lo) lo = a
        if (z > hi) hi = z
      }
      next[b * 2] = lo
      next[b * 2 + 1] = hi
    }
    levels.push(next)
    prev = next
    prevBlocks = count
  }
  cache.set(ch, levels)
  return levels
}

export function buildPeaks(c: Clip): Peaks {
  const length = c.channels[0]?.length ?? 0
  const perChannel = c.channels.map(channelLevels)
  const levelCount = perChannel.length ? Math.min(...perChannel.map((l) => l.length)) : 0
  const levels: PeakLevel[] = []
  for (let L = 0, block = BASE_BLOCK; L < levelCount; L++, block *= LEVEL_FACTOR)
    levels.push({ block, data: perChannel.map((l) => l[L]) })
  return { levels, length, channels: c.channels.length }
}

// Running min/max of rangeMinMax, kept here so the hot path allocates nothing
let accLo = 0
let accHi = 0

/**
 * Folds the exact min/max of samples [a, b) into accLo/accHi: whole blocks
 * from level L, the partial blocks at both ends from finer levels, and at the
 * very edges the samples themselves.
 */
function rangeMinMax(raw: Float32Array, levels: Float32Array[], L: number, a: number, b: number) {
  if (b <= a) return
  if (L < 0) {
    for (let i = a; i < b; i++) {
      const v = raw[i]
      if (v < accLo) accLo = v
      if (v > accHi) accHi = v
    }
    return
  }
  const block = BASE_BLOCK * LEVEL_FACTOR ** L
  const first = Math.ceil(a / block)
  const last = Math.floor(b / block)
  if (first >= last) {
    rangeMinMax(raw, levels, L - 1, a, b)
    return
  }
  const d = levels[L]
  for (let k = first; k < last; k++) {
    const lo = d[k * 2]
    const hi = d[k * 2 + 1]
    if (lo < accLo) accLo = lo
    if (hi > accHi) accHi = hi
  }
  rangeMinMax(raw, levels, L - 1, a, first * block)
  rangeMinMax(raw, levels, L - 1, last * block, b)
}

/**
 * Min/max of channel `ch` for `pixels` columns starting at sample `start`,
 * `samplesPerPixel` apart: [min, max] pairs. Uses the raw clip when zoomed
 * in further than the finest level.
 *
 * Column i covers samples [floor(start + i·spp), floor(start + (i+1)·spp)),
 * and at least the one sample under its left edge when zoomed in past one
 * sample per column. The values are exact (not rounded to block edges).
 * Columns entirely outside the clip get NaN for both.
 */
export function peaksForView(
  c: Clip,
  peaks: Peaks,
  ch: number,
  start: number,
  samplesPerPixel: number,
  pixels: number,
): Float32Array {
  const cols = Math.max(0, Math.floor(pixels))
  const out = new Float32Array(cols * 2)
  const raw = c.channels[ch]
  const n = Math.min(raw?.length ?? 0, peaks.length)
  const levels = peaks.levels.map((l) => l.data[ch])
  const spp = samplesPerPixel > 0 ? samplesPerPixel : 1

  // The coarsest level whose blocks fit in one column; -1 = samples only
  let L = -1
  for (let k = 0; k < peaks.levels.length; k++) if (peaks.levels[k].block <= spp) L = k

  for (let i = 0; i < cols; i++) {
    let a = Math.floor(start + i * spp)
    let b = Math.floor(start + (i + 1) * spp)
    if (b <= a) b = a + 1
    if (b <= 0 || a >= n) {
      out[i * 2] = NaN
      out[i * 2 + 1] = NaN
      continue
    }
    if (a < 0) a = 0
    if (b > n) b = n
    accLo = Infinity
    accHi = -Infinity
    rangeMinMax(raw, levels, L, a, b)
    out[i * 2] = accLo
    out[i * 2 + 1] = accHi
  }
  return out
}
