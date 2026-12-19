import { Maximize2, ScanSearch, ZoomIn, ZoomOut } from 'lucide-react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { clipLength, type Clip, type Marker, type Span } from './lib/clip'
import { buildPeaks } from './lib/peaks'
import { formatTime } from './lib/timecode'
import {
  drawOverlay,
  drawStatic,
  EDGE_HIT,
  layoutFor,
  readColours,
  type Colours,
  type MarkerHit,
} from './waveform/draw'
import { decimalsFor } from './waveform/ticks'
import { clampView, fitView, minSpp, revealView, zoomAround, type View } from './waveform/view'
import { iconButton } from './waveform/styles'
import { nearestZeroCrossing } from './waveform/zeroCross'

export interface WaveformProps {
  clip: Clip
  selection: Span | null
  onSelection: (s: Span | null) => void
  /** Where playback starts and pastes go, in samples (a thin line) */
  cursor: number
  onCursor: (at: number) => void
  /** Playback position while playing, else null; read every animation frame */
  getPlayhead: () => number | null
  playing: boolean
  markers: Marker[]
  onMarkerMove: (id: number, at: number) => void
  /** Selection edges and the cursor snap to the nearest zero crossing */
  snapToZero: boolean
  /** Accessible name, e.g. the file name */
  label: string
}

/** Zoom controls for keyboard shortcuts on the page */
export interface WaveformHandle {
  zoomIn(): void
  zoomOut(): void
  zoomFit(): void
  zoomToSelection(): void
  /** Scroll so this sample is in view */
  reveal(at: number): void
}

/** What a pointer that went down is doing */
type Drag =
  /** Down on the lanes, not moved yet: a click unless it moves */
  | { kind: 'pending'; id: number; x0: number; at: number; touch: boolean }
  /** Drawing a selection (or moving one of its edges) from a fixed anchor */
  | {
      kind: 'select'
      id: number
      anchor: number
      /** Where the moving edge is, in pixels (may be past either side) */
      x: number
      /** Pointer's distance from the edge it grabbed, so the edge doesn't jump */
      dx: number
      last: Span | null
      /** To put back if a second finger turns this into a pinch */
      prevSelection: Span | null
    }
  | { kind: 'marker'; id: number; marker: number; dx: number; at: number; moved: boolean }
  /** Moving the visible window in the overview; grab = pointer's distance from its left edge */
  | { kind: 'overview'; id: number; grab: number }
  | { kind: 'pinch'; ids: [number, number]; at: number; dist: number; spp: number }

/** Zero crossings are searched this far either side, in seconds */
const SNAP_RADIUS = 0.005
/** After the person scrolls or zooms, the playhead doesn't pull the view back for this long */
const HANDS_OFF_MS = 1500

/** Sets a canvas's size in device pixels (which clears it) when it differs */
function resize(c: HTMLCanvasElement, w: number, h: number) {
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
}

const SHORTCUTS =
  'Click to place the cursor, drag to select, drag the selection edges to change it, Shift and click to extend it. ' +
  'Left and Right arrows move the cursor by one second; with Shift they extend the selection. Home and End go to the start and the end. ' +
  'Mouse wheel scrolls; Control or Command with the wheel, or a pinch, zooms.'

/** The waveform: overview strip, time ruler, channels, selection, markers, playhead, zoom */
export const Waveform = forwardRef<WaveformHandle, WaveformProps>(function Waveform(props, ref) {
  const { clip, selection, cursor, markers, playing, label } = props
  const n = clipLength(clip)
  const sr = clip.sampleRate

  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  /** The static layer, drawn off screen */
  const layerRef = useRef<HTMLCanvasElement | null>(null)

  const [size, setSize] = useState({ w: 0, dpr: 1 })
  const [rawView, setRawView] = useState<View>({ start: 0, spp: 1, fit: true })
  /** Bumped when the theme (or the loaded fonts) change, to redraw */
  const [theme, setTheme] = useState(0)
  const [announce, setAnnounce] = useState('')

  const peaks = useMemo(() => buildPeaks(clip), [clip])
  const layout = useMemo(
    () => layoutFor(clip.channels.length, size.w > 0 && size.w < 480),
    [clip.channels.length, size.w],
  )
  // The view kept valid for this clip and width (a fitted view follows both)
  const view = useMemo(() => clampView(rawView, n, size.w), [rawView, n, size.w])

  // Latest values for event handlers and animation frames, which outlive renders
  const latest = useRef({ props, n, view, size, layout })
  const viewRef = useRef(view)
  const colours = useRef<{ theme: number; c: Colours } | null>(null)
  const markerHits = useRef<MarkerHit[]>([])
  const drag = useRef<Drag | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const playhead = useRef<number | null>(null)
  const lastUserMove = useRef(0)
  const autoScroll = useRef(0)
  /** Which selection edge Shift+arrow moves */
  const activeEdge = useRef<'start' | 'end'>('end')
  useLayoutEffect(() => {
    latest.current = { props, n, view, size, layout }
    viewRef.current = view
  })

  /** Change the view now (refs) and on the next render (state) */
  const applyView = useCallback((v: View) => {
    const { n, size } = latest.current
    const next = clampView(v, n, size.w)
    viewRef.current = next
    setRawView(next)
  }, [])

  /** Draws the overlay (selection, cursor, playhead, markers) over the static layer */
  const paint = useCallback(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    const col = colours.current
    const { props: p, n, size, layout } = latest.current
    if (!canvas || !layer || !col || !size.w || canvas.width !== layer.width) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const d = drag.current
    markerHits.current = drawOverlay(ctx, layer, {
      view: viewRef.current,
      width: size.w,
      dpr: size.dpr,
      layout,
      colours: col.c,
      length: n,
      selection: p.selection,
      cursor: p.cursor,
      playhead: playhead.current,
      markers: p.markers,
      dragMarker: d?.kind === 'marker' && d.moved ? { id: d.marker, at: d.at } : null,
    })
  }, [])

  // Width and pixel density: redraw on resize and on browser zoom
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const dpr = window.devicePixelRatio || 1
      setSize((s) => (s.w === w && s.dpr === dpr ? s : { w, dpr }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    let mq: MediaQueryList | null = null
    const onDpr = () => {
      update()
      watch()
    }
    const watch = () => {
      mq?.removeEventListener('change', onDpr)
      mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      mq.addEventListener('change', onDpr)
    }
    watch()
    return () => {
      ro.disconnect()
      mq?.removeEventListener('change', onDpr)
    }
  }, [])

  // Light/dark switches the `dark` class on <html>; fonts arriving change the labels
  useEffect(() => {
    const mo = new MutationObserver(() => setTheme((t) => t + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
    let live = true
    void document.fonts?.ready.then(() => live && setTheme((t) => t + 1))
    return () => {
      live = false
      mo.disconnect()
    }
  }, [])

  // The static layer: only when the clip, zoom, size or theme changes
  useEffect(() => {
    const canvas = canvasRef.current
    const box = boxRef.current
    if (!canvas || !box || !size.w) return
    const W = Math.round(size.w * size.dpr)
    const H = Math.round(layout.height * size.dpr)
    layerRef.current ??= document.createElement('canvas')
    const layer = layerRef.current
    resize(canvas, W, H)
    resize(layer, W, H)
    if (colours.current?.theme !== theme) colours.current = { theme, c: readColours(box) }
    const ctx = layer.getContext('2d')
    if (!ctx) return
    drawStatic(ctx, {
      clip,
      peaks,
      view,
      width: size.w,
      dpr: size.dpr,
      layout,
      colours: colours.current.c,
    })
    paint()
  }, [clip, peaks, view, size, layout, theme, paint])

  // The overlay alone for selection, cursor and marker changes
  useEffect(() => paint(), [selection, cursor, markers, paint])

  // The playhead moves every frame while playing, and the view follows it
  useEffect(() => {
    if (!playing) {
      playhead.current = null
      paint()
      return
    }
    let raf = 0
    const tick = () => {
      const ph = latest.current.props.getPlayhead()
      playhead.current = ph
      const v = viewRef.current
      const w = latest.current.size.w
      if (ph !== null && !v.fit && performance.now() - lastUserMove.current > HANDS_OFF_MS) {
        const visible = w * v.spp
        // Turn the page when it reaches the right edge, or jumps out of view (a loop)
        if (ph < v.start || ph > v.start + visible * 0.97)
          applyView({ ...v, start: ph - visible * 0.03 })
      }
      paint()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, paint, applyView])

  // Zoom and scroll, for the buttons and the page's shortcuts

  const zoomBy = useCallback(
    (factor: number) => {
      const { props: p, n, size } = latest.current
      const v = viewRef.current
      const visible = size.w * v.spp
      // Around the cursor when it's in view, else around the middle
      const inView = p.cursor >= v.start && p.cursor <= v.start + visible
      const at = inView ? p.cursor : v.start + visible / 2
      lastUserMove.current = performance.now()
      applyView(zoomAround(v.spp / factor, at, (at - v.start) / v.spp, n, size.w))
    },
    [applyView],
  )
  const zoomFit = useCallback(() => {
    const { n, size } = latest.current
    applyView(fitView(n, size.w))
  }, [applyView])
  const zoomToSelection = useCallback(() => {
    const { props: p, size } = latest.current
    const s = p.selection
    if (!s || s.end <= s.start || !size.w) return
    const len = s.end - s.start
    lastUserMove.current = performance.now()
    applyView({ start: s.start - len * 0.04, spp: (len * 1.08) / size.w, fit: false })
  }, [applyView])
  const reveal = useCallback(
    (at: number) => {
      const { n, size } = latest.current
      applyView(revealView(viewRef.current, at, n, size.w))
    },
    [applyView],
  )

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoomBy(2),
      zoomOut: () => zoomBy(0.5),
      zoomFit,
      zoomToSelection,
      reveal,
    }),
    [zoomBy, zoomFit, zoomToSelection, reveal],
  )

  // Mouse wheel scrolls (only when there's somewhere to scroll); Ctrl/Cmd or a trackpad pinch zooms
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent) => {
      const { n, size } = latest.current
      const v = viewRef.current
      if (!n || !size.w) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.w : 1
      const x = e.clientX - canvas.getBoundingClientRect().left
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const factor = Math.min(2, Math.max(0.5, Math.exp(e.deltaY * unit * 0.004)))
        lastUserMove.current = performance.now()
        applyView(zoomAround(v.spp * factor, v.start + x * v.spp, x, n, size.w))
        return
      }
      if (v.fit) return
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (!d) return
      e.preventDefault()
      lastUserMove.current = performance.now()
      applyView({ ...v, start: v.start + d * unit * v.spp })
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [applyView])

  // Pointer: click, select, edges, markers, overview, pinch

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const sampleAt = (x: number) => {
    const v = viewRef.current
    return Math.max(0, Math.min(latest.current.n, Math.round(v.start + x * v.spp)))
  }
  const snap = (at: number) => {
    const p = latest.current.props
    if (!p.snapToZero || !p.clip.channels[0]) return at
    return nearestZeroCrossing(p.clip.channels[0], at, Math.round(p.clip.sampleRate * SNAP_RADIUS))
  }

  /** Sets the selection between the anchor and `at` while dragging */
  const selectTo = (d: Extract<Drag, { kind: 'select' }>, at: number) => {
    const span =
      at === d.anchor ? null : { start: Math.min(d.anchor, at), end: Math.max(d.anchor, at) }
    if (span?.start === d.last?.start && span?.end === d.last?.end) return
    d.last = span
    latest.current.props.onSelection(span)
  }

  /** While a selection is dragged past either side, scroll that way */
  const autoScrollTick = () => {
    const d = drag.current
    const w = latest.current.size.w
    const over = d?.kind === 'select' ? (d.x < 0 ? d.x : d.x > w ? d.x - w : 0) : 0
    if (!d || d.kind !== 'select' || !over) {
      autoScroll.current = 0
      return
    }
    const v = viewRef.current
    applyView({ ...v, start: v.start + Math.max(-80, Math.min(80, over)) * v.spp * 0.4 })
    selectTo(d, sampleAt(Math.max(0, Math.min(w, d.x))))
    autoScroll.current = requestAnimationFrame(autoScrollTick)
  }

  /** The hover cursor that says what a press would do */
  const hoverCursor = (x: number, y: number) => {
    const { props: p, layout } = latest.current
    const v = viewRef.current
    if (y < layout.overview.y + layout.overview.h) return v.fit ? 'default' : 'grab'
    if (y >= layout.markers.y && y < layout.markers.y + layout.markers.h && markerAt(x))
      return 'grab'
    const s = p.selection
    if (s) {
      const d = Math.min(
        Math.abs(x - (s.start - v.start) / v.spp),
        Math.abs(x - (s.end - v.start) / v.spp),
      )
      if (d <= EDGE_HIT) return 'ew-resize'
    }
    return 'text'
  }
  const markerAt = (x: number) => {
    // Topmost (last drawn) first; flags are at least 24 px wide to grab
    for (let i = markerHits.current.length - 1; i >= 0; i--) {
      const h = markerHits.current[i]
      if (x >= h.x0 - 6 && x <= Math.max(h.x1, h.x0 + 18)) return h
    }
    return null
  }

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const { props: p, n, layout, size } = latest.current
    if (!n || !size.w) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const { x, y } = local(e)
    const canvas = e.currentTarget
    canvas.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x, y })
    const v = viewRef.current

    // A second finger: pinch to zoom and pan, and undo what the first one started
    if (pointers.current.size === 2 && e.pointerType === 'touch') {
      const d = drag.current
      if (d?.kind === 'select' && d.last !== null) p.onSelection(d.prevSelection ?? null)
      const [a, b] = [...pointers.current.entries()]
      const mid = (a[1].x + b[1].x) / 2
      drag.current = {
        kind: 'pinch',
        ids: [a[0], b[0]],
        at: v.start + mid * v.spp,
        dist: Math.max(30, Math.abs(a[1].x - b[1].x)),
        spp: v.spp,
      }
      return
    }
    if (pointers.current.size > 1) return

    // Overview: drag the visible window, or jump there first
    if (y < layout.overview.y + layout.overview.h) {
      if (v.fit) return
      const wx0 = (v.start / n) * size.w
      const wx1 = ((v.start + size.w * v.spp) / n) * size.w
      let grab = x - wx0
      if (x < wx0 - 4 || x > wx1 + 4) {
        grab = (wx1 - wx0) / 2
        applyView({ ...v, start: ((x - grab) / size.w) * n })
      }
      lastUserMove.current = performance.now()
      drag.current = { kind: 'overview', id: e.pointerId, grab }
      canvas.style.cursor = 'grabbing'
      return
    }

    // Marker flags
    if (y >= layout.markers.y && y < layout.markers.y + layout.markers.h) {
      const hit = markerAt(x)
      const m = hit && p.markers.find((mk) => mk.id === hit.id)
      if (m) {
        const mx = (m.at - v.start) / v.spp
        drag.current = {
          kind: 'marker',
          id: e.pointerId,
          marker: m.id,
          dx: x - mx,
          at: m.at,
          moved: false,
        }
        canvas.style.cursor = 'grabbing'
        return
      }
    }

    const at = sampleAt(x)
    const s = p.selection
    // Selection edges: the nearer edge moves, the other stays
    if (s && !e.shiftKey) {
      const d0 = Math.abs(x - (s.start - v.start) / v.spp)
      const d1 = Math.abs(x - (s.end - v.start) / v.spp)
      if (Math.min(d0, d1) <= EDGE_HIT) {
        drag.current = {
          kind: 'select',
          id: e.pointerId,
          anchor: d0 <= d1 ? s.end : s.start,
          x,
          dx: x - ((d0 <= d1 ? s.start : s.end) - v.start) / v.spp,
          last: s,
          prevSelection: s,
        }
        return
      }
    }
    // Shift+click extends the selection (or makes one from the cursor)
    if (e.shiftKey) {
      const anchor = s
        ? Math.abs(at - s.start) > Math.abs(at - s.end)
          ? s.start
          : s.end
        : p.cursor
      const d: Drag = {
        kind: 'select',
        id: e.pointerId,
        anchor,
        x,
        dx: 0,
        last: s,
        prevSelection: s,
      }
      drag.current = d
      selectTo(d, at)
      return
    }
    drag.current = { kind: 'pending', id: e.pointerId, x0: x, at, touch: e.pointerType === 'touch' }
  }

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = local(e)
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x, y })
    const d = drag.current
    const { n, size } = latest.current
    if (!d) {
      if (e.pointerType === 'mouse') e.currentTarget.style.cursor = hoverCursor(x, y)
      return
    }
    if (d.kind === 'pinch') {
      const a = pointers.current.get(d.ids[0])
      const b = pointers.current.get(d.ids[1])
      if (!a || !b) return
      const mid = (a.x + b.x) / 2
      const dist = Math.max(30, Math.abs(a.x - b.x))
      lastUserMove.current = performance.now()
      applyView(zoomAround((d.spp * d.dist) / dist, d.at, mid, n, size.w))
      return
    }
    if (d.id !== e.pointerId) return
    switch (d.kind) {
      case 'pending': {
        if (Math.abs(x - d.x0) < (d.touch ? 8 : 4)) return
        const sel = latest.current.props.selection
        const next: Drag = {
          kind: 'select',
          id: d.id,
          anchor: d.at,
          x,
          dx: 0,
          last: sel,
          prevSelection: sel,
        }
        drag.current = next
        selectTo(next, sampleAt(x))
        return
      }
      case 'select': {
        d.x = x - d.dx
        selectTo(d, sampleAt(Math.max(0, Math.min(size.w, d.x))))
        if ((d.x < 0 || d.x > size.w) && !autoScroll.current)
          autoScroll.current = requestAnimationFrame(autoScrollTick)
        return
      }
      case 'marker': {
        const at = sampleAt(x - d.dx)
        if (!d.moved && Math.abs(at - d.at) * (1 / viewRef.current.spp) < 2) return
        d.moved = true
        d.at = at
        paint()
        return
      }
      case 'overview': {
        lastUserMove.current = performance.now()
        applyView({ ...viewRef.current, start: ((x - d.grab) / size.w) * n })
        return
      }
    }
  }

  const finish = (e: PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    pointers.current.delete(e.pointerId)
    const d = drag.current
    if (!d) return
    if (d.kind === 'pinch') {
      if (pointers.current.size < 2) drag.current = null
      return
    }
    if (d.id !== e.pointerId) return
    drag.current = null
    cancelAnimationFrame(autoScroll.current)
    autoScroll.current = 0
    const p = latest.current.props
    if (d.kind === 'pending' && !cancelled) {
      // A click: move the cursor there and drop the selection
      const at = snap(d.at)
      p.onCursor(at)
      if (p.selection) p.onSelection(null)
    } else if (d.kind === 'select') {
      const s = d.last
      if (s) {
        const snapped = { start: snap(s.start), end: snap(s.end) }
        const final = snapped.end > snapped.start ? snapped : s
        activeEdge.current =
          sampleAt(Math.max(0, Math.min(latest.current.size.w, d.x))) < d.anchor ? 'start' : 'end'
        if (final.start !== s.start || final.end !== s.end) p.onSelection(final)
        p.onCursor(final.start)
      } else p.onCursor(snap(d.anchor))
    } else if (d.kind === 'marker') {
      if (d.moved && !cancelled) p.onMarkerMove(d.marker, d.at)
      paint()
    }
    const { x, y } = local(e)
    if (e.pointerType === 'mouse') e.currentTarget.style.cursor = hoverCursor(x, y)
  }

  // Keyboard: arrows move the cursor by a second, Shift extends the selection
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const { props: p, n } = latest.current
    const step = e.key === 'ArrowLeft' ? -sr : e.key === 'ArrowRight' ? sr : 0
    if (!step && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    if (!n) return
    const s = p.selection
    const clamp = (v: number) => Math.max(0, Math.min(n, Math.round(v)))
    if (e.shiftKey) {
      // Move the selection's active edge, or start a selection at the cursor
      const anchor = s ? (activeEdge.current === 'start' ? s.end : s.start) : p.cursor
      const moving = s ? (activeEdge.current === 'start' ? s.start : s.end) : p.cursor
      const to = snap(clamp(step ? moving + step : e.key === 'Home' ? 0 : n))
      const span = to === anchor ? null : { start: Math.min(anchor, to), end: Math.max(anchor, to) }
      activeEdge.current = to < anchor ? 'start' : 'end'
      p.onSelection(span)
      p.onCursor(span ? span.start : to)
      setAnnounce(
        span
          ? `Selected ${formatTime((span.end - span.start) / sr)}, from ${formatTime(span.start / sr)} to ${formatTime(span.end / sr)}`
          : `Cursor at ${formatTime(to / sr)}`,
      )
      reveal(to)
      return
    }
    const to = snap(clamp(step ? p.cursor + step : e.key === 'Home' ? 0 : n))
    p.onCursor(to)
    if (s) p.onSelection(null)
    setAnnounce(`Cursor at ${formatTime(to / sr)}`)
    reveal(to)
  }

  const visibleEnd = Math.min(n, view.start + size.w * view.spp)
  const decimals = decimalsFor((visibleEnd - view.start) / sr / 10)
  const canZoomIn = view.spp > minSpp(n, size.w) * (1 + 1e-9)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div role="toolbar" aria-label="Zoom" className="flex gap-1.5">
          <button
            type="button"
            className={iconButton}
            aria-label="Zoom out"
            title="Zoom out"
            disabled={view.fit}
            onClick={() => zoomBy(0.5)}
          >
            <ZoomOut className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label="Zoom in"
            title="Zoom in"
            disabled={!canZoomIn || !n}
            onClick={() => zoomBy(2)}
          >
            <ZoomIn className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label="Zoom to selection"
            title="Zoom to selection"
            disabled={!selection}
            onClick={zoomToSelection}
          >
            <ScanSearch className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label="Fit whole clip"
            title="Fit whole clip"
            disabled={view.fit}
            onClick={zoomFit}
          >
            <Maximize2 className="size-4" aria-hidden />
          </button>
        </div>
        <p className="ml-auto text-xs text-ink-3 tabular-nums">
          <span className="sr-only">Showing </span>
          {formatTime(view.start / sr, decimals)} – {formatTime(visibleEnd / sr, decimals)}
          {!view.fit && <span className="text-ink-3"> of {formatTime(n / sr, decimals)}</span>}
        </p>
      </div>
      <div
        ref={boxRef}
        role="application"
        tabIndex={0}
        aria-label={`Waveform of ${label}`}
        aria-roledescription="audio waveform"
        aria-description={SHORTCUTS}
        onKeyDown={onKeyDown}
        className="overflow-hidden rounded-lg border border-line bg-surface select-none"
      >
        <canvas
          ref={canvasRef}
          aria-hidden
          className="block w-full touch-none"
          style={{ height: layout.height }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => finish(e, false)}
          onPointerCancel={(e) => finish(e, true)}
        />
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  )
})
