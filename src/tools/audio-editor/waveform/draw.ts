/**
 * Canvas drawing for the waveform. The static layer (overview, ruler, channel
 * lanes) is drawn when the clip, zoom, size or theme changes; the overlay
 * (selection, cursor, playhead, markers) is drawn on top of a copy of it.
 */
import type { Clip, Marker, Span } from '../lib/clip'
import { peaksForView, type Peaks } from '../lib/peaks'
import { formatTime } from '../lib/timecode'
import { rulerStep } from './ticks'
import type { View } from './view'

export const OVERVIEW_H = 32
export const RULER_H = 20
export const MARKER_H = 22
/** Pixels either side of a selection edge that grab it (48 px wide in all, for touch) */
export const EDGE_HIT = 12

export interface Band {
  y: number
  h: number
}

export interface Layout {
  overview: Band
  ruler: Band
  markers: Band
  lanes: Band[]
  /** From the ruler to the bottom: where clicks place the cursor and drags select */
  timeline: Band
  height: number
}

/** Heights for a clip with this many channels (about 240 px for stereo) */
export function layoutFor(channels: number, narrow: boolean): Layout {
  const total = narrow ? 144 : 168
  const laneH = channels <= 1 ? total : Math.max(40, Math.floor(total / channels))
  const overview = { y: 0, h: OVERVIEW_H }
  const ruler = { y: overview.h, h: RULER_H }
  const markers = { y: ruler.y + ruler.h, h: MARKER_H }
  const top = markers.y + markers.h
  const lanes = Array.from({ length: Math.max(1, channels) }, (_, i) => ({
    y: top + i * laneH,
    h: laneH,
  }))
  const height = top + lanes.length * laneH
  return { overview, ruler, markers, lanes, timeline: { y: ruler.y, h: height - ruler.y }, height }
}

export interface Colours {
  surface: string
  sunken: string
  line: string
  ink: string
  ink2: string
  ink3: string
  accent: string
  accentText: string
  onAccent: string
  font: string
}

/** The theme's colours, read from the element so light/dark and the tool's accent apply */
export function readColours(el: Element): Colours {
  const cs = getComputedStyle(el)
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
  return {
    surface: v('--surface', '#fff'),
    sunken: v('--sunken', '#eef1f6'),
    line: v('--line', '#dde2eb'),
    ink: v('--ink', '#131925'),
    ink2: v('--ink-2', '#394254'),
    ink3: v('--ink-3', '#576174'),
    accent: v('--accent', '#0367a0'),
    accentText: v('--accent-text', '#035e92'),
    onAccent: v('--on-accent', '#fff'),
    font: cs.fontFamily || 'sans-serif',
  }
}

/** A 1 px line centred on a device pixel, so it stays sharp */
const crisp = (x: number, dpr: number) => (Math.round(x * dpr) + 0.5) / dpr

/** Channel names shown on the lanes */
function laneName(i: number, channels: number): string {
  if (channels === 1) return ''
  if (channels === 2) return i ? 'R' : 'L'
  return String(i + 1)
}

export interface StaticArgs {
  clip: Clip
  peaks: Peaks
  view: View
  /** CSS pixels */
  width: number
  dpr: number
  layout: Layout
  colours: Colours
}

export function drawStatic(ctx: CanvasRenderingContext2D, a: StaticArgs) {
  const { clip, peaks, view, width: w, dpr, layout: L, colours: c } = a
  const n = peaks.length
  const h = L.height
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = c.surface
  ctx.fillRect(0, 0, w, h)

  // Overview: the whole clip, all channels together
  const ov = L.overview
  ctx.fillStyle = c.sunken
  ctx.fillRect(0, ov.y, w, ov.h)
  if (n > 0) {
    const cols = Math.round(w * dpr)
    const sppDev = n / cols
    const merged = peaksForView(clip, peaks, 0, 0, sppDev, cols)
    for (let ch = 1; ch < peaks.channels; ch++) {
      const more = peaksForView(clip, peaks, ch, 0, sppDev, cols)
      for (let i = 0; i < merged.length; i += 2) {
        if (more[i] < merged[i]) merged[i] = more[i]
        if (more[i + 1] > merged[i + 1]) merged[i + 1] = more[i + 1]
      }
    }
    fillColumns(ctx, merged, dpr, ov.y + ov.h / 2, (ov.h - 6) / 2, ov.y + 1, ov.y + ov.h - 1)
    ctx.fillStyle = c.ink3
    ctx.fill(columnsPath)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = c.line
  ctx.fillRect(0, ov.y + ov.h - 1, w, 1)

  // Past the end of a short clip zoomed right in
  const endX = (n - view.start) / view.spp
  if (endX < w) {
    ctx.fillStyle = c.sunken
    ctx.fillRect(Math.max(0, endX), L.timeline.y, w - Math.max(0, endX), L.timeline.h)
  }

  drawRuler(ctx, a)

  // Marker band: plain, with a line under it
  ctx.fillStyle = c.line
  ctx.fillRect(0, L.markers.y + L.markers.h - 1, w, 1)

  // One lane per channel
  for (let ch = 0; ch < L.lanes.length; ch++) {
    const lane = L.lanes[ch]
    const mid = lane.y + lane.h / 2
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = c.line
    if (ch > 0) ctx.fillRect(0, lane.y, w, 1)
    ctx.fillRect(0, Math.round(mid * dpr) / dpr, Math.min(w, Math.max(0, endX)), 1 / dpr)
    if (ch >= peaks.channels || n === 0) continue
    drawLaneWave(ctx, a, ch, lane)
    const name = laneName(ch, L.lanes.length)
    if (name) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.font = `600 11px ${c.font}`
      const tw = ctx.measureText(name).width
      ctx.fillStyle = c.surface
      ctx.globalAlpha = 0.85
      roundRect(ctx, 6, lane.y + 5, tw + 10, 17, 4)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.strokeStyle = c.line
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.fillStyle = c.ink2
      ctx.textBaseline = 'middle'
      ctx.fillText(name, 11, lane.y + 14)
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

/** One path of 1-device-pixel columns, reused between draws */
let columnsPath = new Path2D()

/**
 * Builds columnsPath from [min, max] pairs, one per device pixel. Each column
 * reaches its neighbour, so steep parts look connected rather than dotted.
 */
function fillColumns(
  ctx: CanvasRenderingContext2D,
  mm: Float32Array,
  dpr: number,
  mid: number,
  amp: number,
  top: number,
  bottom: number,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const path = new Path2D()
  const m = mid * dpr
  const a = amp * dpr
  const t = top * dpr
  const b = bottom * dpr
  let prevLo = NaN
  let prevHi = NaN
  for (let i = 0, x = 0; i < mm.length; i += 2, x++) {
    let lo = mm[i]
    let hi = mm[i + 1]
    if (lo !== lo) {
      prevLo = prevHi = NaN
      continue
    }
    const ownLo = lo
    const ownHi = hi
    if (prevHi < lo) lo = prevHi
    if (prevLo > hi) hi = prevLo
    prevLo = ownLo
    prevHi = ownHi
    let y0 = m - hi * a
    let y1 = m - lo * a
    if (y0 < t) y0 = t
    if (y1 > b) y1 = b
    path.rect(x, y0, 1, Math.max(1, y1 - y0))
  }
  columnsPath = path
}

function drawLaneWave(ctx: CanvasRenderingContext2D, a: StaticArgs, ch: number, lane: Band) {
  const { clip, peaks, view, width: w, dpr, colours: c } = a
  const sppDev = view.spp / dpr
  const mid = lane.y + lane.h / 2
  const amp = (lane.h / 2) * 0.92
  if (sppDev >= 1) {
    const cols = Math.ceil(w * dpr)
    const mm = peaksForView(clip, peaks, ch, view.start, sppDev, cols)
    fillColumns(ctx, mm, dpr, mid, amp, lane.y + 1, lane.y + lane.h)
    ctx.fillStyle = c.accent
    ctx.fill(columnsPath)
    return
  }
  // Zoomed in: a line through the samples, with dots once they're far apart
  const data = clip.channels[ch]
  const n = data.length
  const first = Math.max(0, Math.floor(view.start) - 1)
  const last = Math.min(n - 1, Math.ceil(view.start + w * view.spp) + 1)
  const top = lane.y + 1
  const bottom = lane.y + lane.h - 1
  const yOf = (v: number) => Math.max(top, Math.min(bottom, mid - v * amp))
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, lane.y, w, lane.h)
  ctx.clip()
  ctx.beginPath()
  for (let i = first; i <= last; i++) {
    const x = (i - view.start) / view.spp
    if (i === first) ctx.moveTo(x, yOf(data[i]))
    else ctx.lineTo(x, yOf(data[i]))
  }
  ctx.strokeStyle = c.accent
  ctx.lineWidth = 1.25
  ctx.lineJoin = 'round'
  ctx.stroke()
  if (1 / view.spp >= 5) {
    ctx.fillStyle = c.accent
    ctx.beginPath()
    for (let i = first; i <= last; i++) {
      const x = (i - view.start) / view.spp
      const y = yOf(data[i])
      ctx.moveTo(x + 2.25, y)
      ctx.arc(x, y, 2.25, 0, Math.PI * 2)
    }
    ctx.fill()
  }
  ctx.restore()
}

function drawRuler(ctx: CanvasRenderingContext2D, a: StaticArgs) {
  const { clip, view, width: w, dpr, layout: L, colours: c } = a
  const r = L.ruler
  const sr = clip.sampleRate
  const secPerPx = view.spp / sr
  const { step, minor, decimals } = rulerStep(secPerPx)
  const t0 = view.start / sr
  const t1 = (view.start + w * view.spp) / sr
  const dur = a.peaks.length / sr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = c.line
  ctx.fillRect(0, r.y + r.h - 1, w, 1)
  ctx.font = `11px ${c.font}`
  ctx.textBaseline = 'alphabetic'
  const minorStep = step / minor
  for (let k = Math.floor(t0 / minorStep); k * minorStep <= t1; k++) {
    const t = k * minorStep
    if (t > dur + 1e-9) break
    const x = crisp((t * sr - view.start) / view.spp, dpr)
    if (k % minor === 0) {
      ctx.fillStyle = c.ink3
      ctx.fillRect(x - 0.5 / dpr, r.y + 3, 1 / dpr, r.h - 3)
      ctx.fillStyle = c.ink2
      ctx.fillText(formatTime(t, decimals), x + 4, r.y + 13)
    } else {
      ctx.fillStyle = c.ink3
      ctx.fillRect(x - 0.5 / dpr, r.y + r.h - 5, 1 / dpr, 4)
    }
  }
}

export interface MarkerHit {
  id: number
  x0: number
  x1: number
}

export interface OverlayArgs {
  view: View
  width: number
  dpr: number
  layout: Layout
  colours: Colours
  length: number
  selection: Span | null
  cursor: number
  playhead: number | null
  markers: readonly Marker[]
  /** A marker being dragged, drawn here instead of where it is */
  dragMarker: { id: number; at: number } | null
}

/** Copies the static layer and draws the moving parts on top. Returns where the marker flags are. */
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  a: OverlayArgs,
): MarkerHit[] {
  const { view, width: w, dpr, layout: L, colours: c, length: n } = a
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(layer, 0, 0)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const xOf = (s: number) => (s - view.start) / view.spp
  const ov = L.overview
  const ovX = (s: number) => (n > 0 ? (s / n) * w : 0)
  const tl = L.timeline
  const lanesTop = L.markers.y + L.markers.h

  // Overview: dim what's outside the visible part, frame the visible part
  if (n > 0) {
    const vx0 = ovX(view.start)
    const vx1 = Math.max(vx0 + 3, ovX(view.start + w * view.spp))
    if (a.selection) {
      ctx.fillStyle = c.accent
      ctx.globalAlpha = 0.28
      const sx = ovX(a.selection.start)
      ctx.fillRect(sx, ov.y, Math.max(1, ovX(a.selection.end) - sx), ov.h - 1)
      ctx.globalAlpha = 1
    }
    if (!view.fit) {
      ctx.fillStyle = c.surface
      ctx.globalAlpha = 0.55
      ctx.fillRect(0, ov.y, vx0, ov.h - 1)
      ctx.fillRect(vx1, ov.y, w - vx1, ov.h - 1)
      ctx.globalAlpha = 1
      ctx.strokeStyle = c.ink2
      ctx.lineWidth = 1.5
      roundRect(ctx, vx0 + 0.75, ov.y + 1.75, vx1 - vx0 - 1.5, ov.h - 4.5, 3)
      ctx.stroke()
    }
    ctx.fillStyle = c.ink
    ctx.fillRect(crisp(ovX(a.cursor), dpr) - 0.5, ov.y, 1, ov.h - 1)
    if (a.playhead !== null) {
      ctx.fillStyle = c.accentText
      ctx.fillRect(ovX(a.playhead) - 1, ov.y, 2, ov.h - 1)
    }
  }

  // Selection: a tinted band with a grip on each edge
  if (a.selection) {
    const x0 = xOf(a.selection.start)
    const x1 = xOf(a.selection.end)
    if (x1 >= -EDGE_HIT && x0 <= w + EDGE_HIT) {
      ctx.fillStyle = c.accent
      ctx.globalAlpha = 0.18
      ctx.fillRect(x0, tl.y, x1 - x0, tl.h)
      ctx.globalAlpha = 1
      for (const x of [x0, x1]) {
        if (x < -EDGE_HIT || x > w + EDGE_HIT) continue
        const cx = crisp(x, dpr)
        ctx.fillStyle = c.accent
        ctx.fillRect(cx - 0.5, tl.y, 1, tl.h)
        // Grip in the middle of the lanes
        const gy = lanesTop + (L.height - lanesTop) / 2 - 14
        ctx.fillStyle = c.accent
        roundRect(ctx, cx - 4, gy, 8, 28, 4)
        ctx.fill()
        ctx.strokeStyle = c.surface
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fillStyle = c.onAccent
        ctx.fillRect(cx - 1.5, gy + 9, 1, 10)
        ctx.fillRect(cx + 0.5, gy + 9, 1, 10)
      }
    }
  }

  // Markers: a dashed line through the lanes and a flag with the name
  const hits: MarkerHit[] = []
  ctx.font = `600 11px ${c.font}`
  ctx.textBaseline = 'middle'
  for (const m of a.markers) {
    const at = a.dragMarker?.id === m.id ? a.dragMarker.at : m.at
    const x = crisp(xOf(at), dpr)
    const label = m.label.length > 24 ? `${m.label.slice(0, 23)}…` : m.label || 'Marker'
    const tw = ctx.measureText(label).width
    const fw = tw + 12
    if (x + fw < 0 || x > w + 2) continue
    ctx.strokeStyle = c.ink3
    ctx.lineWidth = 1
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(x, lanesTop)
    ctx.lineTo(x, L.height)
    ctx.stroke()
    ctx.setLineDash([])
    const fy = L.markers.y + 3
    const fh = L.markers.h - 7
    ctx.fillStyle = c.ink2
    ctx.fillRect(x - 0.5, fy, 1.5, L.markers.h - 3)
    roundRect(ctx, x, fy, fw, fh, [0, 4, 4, 0])
    ctx.fill()
    ctx.fillStyle = c.surface
    ctx.fillText(label, x + 6, fy + fh / 2 + 0.5)
    hits.push({ id: m.id, x0: x, x1: x + fw })
  }

  // Cursor: a thin line from the ruler down
  const cx = xOf(a.cursor)
  if (cx >= -1 && cx <= w + 1) {
    ctx.fillStyle = c.ink
    ctx.fillRect(crisp(cx, dpr) - 0.5 / dpr, tl.y, Math.max(1, dpr) / dpr, tl.h)
    // A small notch in the ruler so it can be found among the ticks
    ctx.beginPath()
    ctx.moveTo(cx - 4, tl.y)
    ctx.lineTo(cx + 4, tl.y)
    ctx.lineTo(cx, tl.y + 5)
    ctx.closePath()
    ctx.fill()
  }

  // Playhead: thicker, in the accent, with a head in the ruler
  if (a.playhead !== null) {
    const px = xOf(a.playhead)
    if (px >= -2 && px <= w + 2) {
      ctx.fillStyle = c.accentText
      ctx.fillRect(px - 1, tl.y, 2, tl.h)
      ctx.beginPath()
      ctx.moveTo(px - 6, tl.y)
      ctx.lineTo(px + 6, tl.y)
      ctx.lineTo(px, tl.y + 8)
      ctx.closePath()
      ctx.fill()
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  return hits
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | number[],
) {
  ctx.beginPath()
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r)
}
