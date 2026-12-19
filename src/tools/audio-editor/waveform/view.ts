/** Which part of the clip the waveform shows, and the zoom limits */

export interface View {
  /** First sample at the left edge (may be fractional) */
  start: number
  /** Samples per CSS pixel */
  spp: number
  /** Showing the whole clip: stays that way when the clip or the width changes */
  fit: boolean
}

/** Most zoomed in: one sample per this many pixels */
export const MAX_PX_PER_SAMPLE = 8

/** Most samples per pixel: the whole clip fits */
export function maxSpp(length: number, width: number): number {
  return width > 0 ? Math.max(length, 1) / width : 1
}

export function minSpp(length: number, width: number): number {
  return Math.min(1 / MAX_PX_PER_SAMPLE, maxSpp(length, width))
}

/** The view kept inside the zoom limits and the clip */
export function clampView(v: View, length: number, width: number): View {
  const hi = maxSpp(length, width)
  const lo = minSpp(length, width)
  const spp = v.fit ? hi : Math.max(lo, Math.min(hi, v.spp))
  const fit = spp >= hi * (1 - 1e-9)
  const maxStart = Math.max(0, length - width * spp)
  const start = fit ? 0 : Math.max(0, Math.min(maxStart, v.start))
  return { start, spp, fit }
}

export function fitView(length: number, width: number): View {
  return clampView({ start: 0, spp: 1, fit: true }, length, width)
}

/** Zoom to `spp`, keeping sample `at` under pixel `x` */
export function zoomAround(
  spp: number,
  at: number,
  x: number,
  length: number,
  width: number,
): View {
  return clampView({ start: at - x * spp, spp, fit: false }, length, width)
}

/** Scroll so `at` is in view, with a margin, moving as little as possible */
export function revealView(v: View, at: number, length: number, width: number): View {
  const visible = width * v.spp
  const margin = visible * 0.08
  if (at >= v.start + margin && at <= v.start + visible - margin) return v
  const start = at < v.start + margin ? at - margin : at - visible + margin
  return clampView({ ...v, start, fit: false }, length, width)
}
