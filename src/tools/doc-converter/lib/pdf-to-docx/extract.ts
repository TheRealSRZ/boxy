/**
 * Reads one PDF page with pdf.js: its text with fonts and colours, the lines
 * and filled boxes that make up tables, pictures, links, and areas that are
 * drawings. Works in the browser and, for tests, in Node.
 */
import type { PDFPageProxy } from 'pdfjs-dist'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'
import { parseFontName } from './fontNames'
import type { Box, FontStyle, PageData, PageImage, PageLink, Rect, Rule, TextRun } from './model'

type Matrix = [number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ]
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** The operator numbers pdf.js uses, passed in so this file needn't load pdf.js itself */
export type OpsTable = Record<string, number>

/** Turns raw picture pixels from pdf.js into PNG or JPEG bytes */
export type ImageEncoder = (img: {
  width: number
  height: number
  /** pdf.js ImageKind: 1 = 1-bit grey, 2 = RGB, 3 = RGBA */
  kind?: number
  data?: Uint8Array | Uint8ClampedArray
  bitmap?: ImageBitmap
}) => Promise<{ data: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null>

interface ShowSpan {
  x0: number
  x1: number
  y: number
  color: string
  invisible: boolean
  /** Each drawn character and where it sits, to split text that changes colour mid-way */
  glyphs: Glyph[]
}

interface Glyph {
  u: string
  x0: number
  x1: number
}

interface GState {
  ctm: Matrix
  fill: string
  stroke: string
  lineWidth: number
  textMatrix: Matrix
  x: number
  y: number
  lineX: number
  lineY: number
  font: string
  fontSize: number
  fontMatrix0: number
  charSpacing: number
  wordSpacing: number
  hScale: number
  leading: number
  rise: number
  mode: number
}

function hex(color: unknown): string | null {
  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))
    return color.slice(1).toLowerCase()
  return null
}

/** Draw commands inside pdf.js's constructPath data */
const MOVE = 0
const LINE = 1
const CURVE = 2
const QUAD = 3
const CLOSE = 4

interface PathShape {
  rects: Rect[]
  segments: [number, number, number, number][]
  curved: boolean
  bbox: Rect | null
}

/** Rectangles and straight lines in a path, in page coordinates */
function readPath(data: ArrayLike<number>, m: Matrix): PathShape {
  const shape: PathShape = { rects: [], segments: [], curved: false, bbox: null }
  let pts: [number, number][] = []
  let start: [number, number] | null = null
  const flush = (closed: boolean) => {
    if (pts.length === 0) return
    const p = pts
    pts = []
    // A closed 4-sided axis-aligned path is a rectangle
    const uniq = closed && p.length === 5 && near(p[0], p[4]) ? p.slice(0, 4) : p
    if (closed && uniq.length === 4 && isAxisRect(uniq)) {
      const xs = uniq.map((q) => q[0])
      const ys = uniq.map((q) => q[1])
      shape.rects.push({
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      })
      return
    }
    for (let i = 1; i < p.length; i++)
      shape.segments.push([p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]])
    if (closed && p.length > 2 && !near(p[0], p[p.length - 1]))
      shape.segments.push([p[p.length - 1][0], p[p.length - 1][1], p[0][0], p[0][1]])
  }
  const grow = (x: number, y: number) => {
    const b = shape.bbox
    if (!b) shape.bbox = { x0: x, y0: y, x1: x, y1: y }
    else {
      b.x0 = Math.min(b.x0, x)
      b.y0 = Math.min(b.y0, y)
      b.x1 = Math.max(b.x1, x)
      b.y1 = Math.max(b.y1, y)
    }
  }
  for (let i = 0; i < data.length;) {
    const cmd = data[i++]
    if (cmd === MOVE) {
      flush(false)
      const q = apply(m, data[i++], data[i++])
      start = q
      pts.push(q)
      grow(...q)
    } else if (cmd === LINE) {
      const q = apply(m, data[i++], data[i++])
      pts.push(q)
      grow(...q)
    } else if (cmd === CURVE || cmd === QUAD) {
      const n = cmd === CURVE ? 3 : 2
      let q: [number, number] = [0, 0]
      for (let k = 0; k < n; k++) {
        q = apply(m, data[i++], data[i++])
        grow(...q)
      }
      shape.curved = true
      pts = [q]
    } else if (cmd === CLOSE) {
      if (start && pts.length) pts.push(start)
      flush(true)
    } else break
  }
  flush(false)
  return shape
}

function near(a: [number, number], b: [number, number], tol = 0.5): boolean {
  return Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol
}

function isAxisRect(p: [number, number][]): boolean {
  for (let i = 0; i < 4; i++) {
    const a = p[i]
    const b = p[(i + 1) % 4]
    if (Math.abs(a[0] - b[0]) > 0.5 && Math.abs(a[1] - b[1]) > 0.5) return false
  }
  return true
}

const THIN = 2.5

/**
 * Read a page. `ops` is pdf.js's OPS table; `encode` turns pictures into
 * PNG/JPEG (leave it out to skip pictures).
 */
export async function extractPage(
  page: PDFPageProxy,
  index: number,
  OPS: OpsTable,
  encode?: ImageEncoder,
): Promise<PageData> {
  const viewport = page.getViewport({ scale: 1 })
  const vt = viewport.transform as Matrix
  const opList = await page.getOperatorList()
  const content = await page.getTextContent({ includeMarkedContent: false })

  const spans: ShowSpan[] = []
  const rules: Rule[] = []
  const boxes: Box[] = []
  const drawings: Rect[] = []
  const imageSpots: { id: string | null; inline?: unknown; rect: Rect }[] = []

  let gs: GState = {
    ctm: IDENTITY,
    fill: '000000',
    stroke: '000000',
    lineWidth: 1,
    textMatrix: IDENTITY,
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
    font: '',
    fontSize: 0,
    fontMatrix0: 0.001,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 1,
    leading: 0,
    rise: 0,
    mode: 0,
  }
  const stack: GState[] = []

  const toPage = (m: Matrix) => mul(m, vt)

  const addRect = (r: Rect, filled: boolean, stroked: boolean) => {
    const w = r.x1 - r.x0
    const h = r.y1 - r.y0
    if (filled) {
      if (h <= THIN && w > h * 3) {
        rules.push({
          x0: r.x0,
          x1: r.x1,
          y0: (r.y0 + r.y1) / 2,
          y1: (r.y0 + r.y1) / 2,
          dir: 'h',
          width: Math.max(h, 0.25),
          color: gs.fill,
        })
        return
      }
      if (w <= THIN && h > w * 3) {
        rules.push({
          x0: (r.x0 + r.x1) / 2,
          x1: (r.x0 + r.x1) / 2,
          y0: r.y0,
          y1: r.y1,
          dir: 'v',
          width: Math.max(w, 0.25),
          color: gs.fill,
        })
        return
      }
      if (gs.fill !== 'ffffff' && w > 1 && h > 1) boxes.push({ ...r, fill: gs.fill })
    }
    if (stroked) {
      const lw = Math.max(0.25, gs.lineWidth * Math.hypot(gs.ctm[0], gs.ctm[1]))
      const c = gs.stroke
      rules.push({ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y0, dir: 'h', width: lw, color: c })
      rules.push({ x0: r.x0, x1: r.x1, y0: r.y1, y1: r.y1, dir: 'h', width: lw, color: c })
      rules.push({ x0: r.x0, x1: r.x0, y0: r.y0, y1: r.y1, dir: 'v', width: lw, color: c })
      rules.push({ x0: r.x1, x1: r.x1, y0: r.y0, y1: r.y1, dir: 'v', width: lw, color: c })
    }
  }

  const { fnArray, argsArray } = opList
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]
    const args = argsArray[i] as unknown[]
    switch (fn) {
      case OPS.save:
        stack.push({ ...gs })
        break
      case OPS.restore:
        gs = stack.pop() ?? gs
        break
      case OPS.transform:
        gs.ctm = mul(args as Matrix, gs.ctm)
        break
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...gs })
        const m = args[0] as Matrix | null
        if (m && m.length === 6) gs.ctm = mul(m, gs.ctm)
        break
      }
      case OPS.paintFormXObjectEnd:
        gs = stack.pop() ?? gs
        break
      case OPS.setLineWidth:
        gs.lineWidth = args[0] as number
        break
      case OPS.setFillRGBColor:
        gs.fill = hex(args[0]) ?? gs.fill
        break
      case OPS.setStrokeRGBColor:
        gs.stroke = hex(args[0]) ?? gs.stroke
        break
      case OPS.beginText:
        gs.textMatrix = IDENTITY
        gs.x = gs.y = gs.lineX = gs.lineY = 0
        break
      case OPS.setTextMatrix: {
        const m = (Array.isArray(args[0]) || ArrayBuffer.isView(args[0]) ? args[0] : args) as Matrix
        gs.textMatrix = [m[0], m[1], m[2], m[3], m[4], m[5]]
        gs.x = gs.y = gs.lineX = gs.lineY = 0
        break
      }
      case OPS.moveText:
        gs.x = gs.lineX += args[0] as number
        gs.y = gs.lineY += args[1] as number
        break
      case OPS.setLeadingMoveText:
        gs.leading = args[1] as number
        gs.x = gs.lineX += args[0] as number
        gs.y = gs.lineY += args[1] as number
        break
      case OPS.setLeading:
        gs.leading = -(args[0] as number)
        break
      case OPS.nextLine:
        gs.x = gs.lineX
        gs.y = gs.lineY += gs.leading
        break
      case OPS.setFont: {
        gs.font = args[0] as string
        gs.fontSize = Math.abs(args[1] as number)
        try {
          const f = page.commonObjs.get(gs.font) as { fontMatrix?: number[] }
          gs.fontMatrix0 = f?.fontMatrix?.[0] ?? 0.001
        } catch {
          gs.fontMatrix0 = 0.001
        }
        break
      }
      case OPS.setCharSpacing:
        gs.charSpacing = args[0] as number
        break
      case OPS.setWordSpacing:
        gs.wordSpacing = args[0] as number
        break
      case OPS.setHScale:
        gs.hScale = (args[0] as number) / 100
        break
      case OPS.setTextRise:
        gs.rise = args[0] as number
        break
      case OPS.setTextRenderingMode:
        gs.mode = args[0] as number
        break
      case OPS.showText:
      case OPS.showSpacedText:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText: {
        if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
          gs.x = gs.lineX
          gs.y = gs.lineY += gs.leading
        }
        const glyphs = args[args.length - 1] as (
          { width: number; isSpace?: boolean; unicode?: string } | number
        )[]
        if (!Array.isArray(glyphs)) break
        const startX = gs.x
        const m = toPage(mul(gs.textMatrix, gs.ctm))
        const placed: Glyph[] = []
        let adv = 0
        for (const g of glyphs) {
          if (typeof g === 'number') {
            adv -= ((g * gs.fontSize) / 1000) * gs.hScale
            continue
          }
          const step =
            (g.width * gs.fontSize * gs.fontMatrix0 +
              gs.charSpacing +
              (g.isSpace ? gs.wordSpacing : 0)) *
            gs.hScale
          if (g.unicode && g.unicode.trim()) {
            const [gx0] = apply(m, startX + adv, gs.y + gs.rise)
            const [gx1] = apply(m, startX + adv + step, gs.y + gs.rise)
            placed.push({ u: g.unicode, x0: Math.min(gx0, gx1), x1: Math.max(gx0, gx1) })
          }
          adv += step
        }
        gs.x += adv
        const [ax, ay] = apply(m, startX, gs.y + gs.rise)
        const [bx] = apply(m, startX + adv, gs.y + gs.rise)
        spans.push({
          x0: Math.min(ax, bx),
          x1: Math.max(ax, bx),
          y: ay,
          color: gs.mode === 1 || gs.mode === 5 ? gs.stroke : gs.fill,
          invisible: gs.mode === 3 || gs.mode === 7,
          glyphs: placed,
        })
        break
      }
      case OPS.constructPath: {
        const op = args[0] as number
        const raw = args[1] as unknown[]
        const data = (raw?.[0] ?? null) as ArrayLike<number> | null
        if (!data || op === OPS.endPath) break
        const filled = op !== OPS.stroke && op !== OPS.closeStroke
        const stroked =
          op === OPS.stroke ||
          op === OPS.closeStroke ||
          op === OPS.fillStroke ||
          op === OPS.eoFillStroke ||
          op === OPS.closeFillStroke ||
          op === OPS.closeEOFillStroke
        const shape = readPath(data, toPage(gs.ctm))
        for (const r of shape.rects) addRect(r, filled, stroked)
        const lw = Math.max(0.25, gs.lineWidth * Math.hypot(gs.ctm[0], gs.ctm[1]))
        let diagonal = 0
        for (const [x0, y0, x1, y1] of shape.segments) {
          if (Math.abs(y0 - y1) < 0.5 && stroked)
            rules.push({
              x0: Math.min(x0, x1),
              x1: Math.max(x0, x1),
              y0,
              y1: y0,
              dir: 'h',
              width: lw,
              color: gs.stroke,
            })
          else if (Math.abs(x0 - x1) < 0.5 && stroked)
            rules.push({
              x0,
              x1: x0,
              y0: Math.min(y0, y1),
              y1: Math.max(y0, y1),
              dir: 'v',
              width: lw,
              color: gs.stroke,
            })
          else diagonal++
        }
        // Curves and slanted lines are drawings (charts, logos, diagrams)
        if ((shape.curved || diagonal > 0) && shape.bbox) {
          const b = shape.bbox
          if (b.x1 - b.x0 > 2 || b.y1 - b.y0 > 2) drawings.push({ ...b })
        }
        break
      }
      case OPS.paintImageXObject:
      case OPS.paintImageXObjectRepeat:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject: {
        const m = toPage(gs.ctm)
        const corners = [apply(m, 0, 0), apply(m, 1, 0), apply(m, 0, 1), apply(m, 1, 1)]
        const xs = corners.map((c) => c[0])
        const ys = corners.map((c) => c[1])
        const rect = {
          x0: Math.min(...xs),
          y0: Math.min(...ys),
          x1: Math.max(...xs),
          y1: Math.max(...ys),
        }
        if (rect.x1 - rect.x0 < 3 || rect.y1 - rect.y0 < 3) break
        if (fn === OPS.paintInlineImageXObject) imageSpots.push({ id: null, inline: args[0], rect })
        else if (fn === OPS.paintImageMaskXObject) drawings.push(rect)
        else imageSpots.push({ id: args[0] as string, rect })
        break
      }
    }
  }

  // ---- Text, with real font names and the colours found above ----
  const fontCache = new Map<string, FontStyle>()
  const styleOf = (fontName: string): FontStyle => {
    let s = fontCache.get(fontName)
    if (s) return s
    let raw = ''
    let mono = false
    let serif = false
    try {
      const f = page.commonObjs.get(fontName) as {
        name?: string
        isMonospace?: boolean
        isSerifFont?: boolean
        bold?: boolean
        italic?: boolean
        black?: boolean
      }
      raw = f?.name ?? ''
      mono = Boolean(f?.isMonospace)
      serif = Boolean(f?.isSerifFont)
      s = parseFontName(raw || 'Arial', { mono, serif })
      if (f?.bold || f?.black) s.bold = true
      if (f?.italic) s.italic = true
    } catch {
      s = parseFontName('Arial')
    }
    fontCache.set(fontName, s)
    return s
  }

  const runs: TextRun[] = []
  for (const raw of content.items) {
    const item = raw as TextItem
    if (!('str' in item) || !item.str) continue
    const t = mul(item.transform as Matrix, vt)
    // Skip text that isn't horizontal on the page, like a sideways note in the margin
    if (Math.abs(t[1]) > Math.abs(t[0]) * 0.2 || t[0] <= 0) continue
    const x = t[4]
    const y = t[5]
    const size = Math.hypot(t[2], t[3])
    if (size < 1) continue
    const w = item.width
    if (!item.str.trim() && w <= 0) continue
    const font = styleOf(item.fontName)
    // Colour: the drawn text on this baseline that overlaps this piece the most
    let color = '000000'
    let invisible = false
    let best = 0
    for (const s of spans) {
      if (Math.abs(s.y - y) > size * 0.35) continue
      const ov = Math.min(s.x1, x + w) - Math.max(s.x0, x)
      const score = w > 0 ? ov : s.x0 <= x + 0.5 && s.x1 >= x - 0.5 ? 1 : 0
      if (score > best) {
        best = score
        color = s.color
        invisible = s.invisible
      }
    }
    const run: TextRun = { text: item.str, x, y, w, size, font, color }
    if (invisible) run.invisible = true
    runs.push(...splitRun(run, spans, rules))
  }

  // Bullets drawn as small dots (Chrome and Google Docs do this) become bullet characters
  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i]
    const dw = d.x1 - d.x0
    const dh = d.y1 - d.y0
    if (dw <= 0 || dh <= 0 || dw > 8 || dh > 8 || dw / dh > 1.6 || dh / dw > 1.6) continue
    const cy = (d.y0 + d.y1) / 2
    const next = runs.find(
      (r) =>
        r.text.trim() &&
        dw < r.size * 0.6 &&
        r.x > d.x1 &&
        r.x - d.x1 < r.size * 3 &&
        Math.abs(r.y - r.size * 0.3 - cy) < r.size * 0.3,
    )
    if (!next) continue
    // Text already sits there: the dot is decoration, not a bullet
    if (runs.some((r) => r.x < d.x1 && r.x + r.w > d.x0 && Math.abs(r.y - next.y) < 2)) continue
    runs.push({
      text: '•',
      x: d.x0,
      y: next.y,
      w: dw,
      size: next.size,
      font: next.font,
      color: next.color,
    })
    drawings.splice(i, 1)
  }

  // ---- Pictures ----
  const images: PageImage[] = []
  if (encode) {
    for (const spot of imageSpots) {
      try {
        const img = spot.inline
          ? (spot.inline as Parameters<ImageEncoder>[0])
          : await new Promise<Parameters<ImageEncoder>[0] | null>((resolve) => {
              const id = spot.id as string
              const objs = id.startsWith('g_') ? page.commonObjs : page.objs
              let done = false
              const timer = setTimeout(() => {
                if (!done) resolve(null)
              }, 4000)
              objs.get(id, (v: unknown) => {
                done = true
                clearTimeout(timer)
                resolve(v as Parameters<ImageEncoder>[0])
              })
            })
        if (!img || !img.width || !img.height) continue
        const enc = await encode(img)
        if (!enc) continue
        images.push({ ...spot.rect, ...enc, key: spot.id ?? `inline-${images.length}` })
      } catch {
        // A picture that can't be read is left out
      }
    }
  }

  // ---- Links ----
  const links: PageLink[] = []
  try {
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== 'Link' || typeof a.url !== 'string' || !a.rect) continue
      const [x0, y0] = apply(vt, a.rect[0], a.rect[1])
      const [x1, y1] = apply(vt, a.rect[2], a.rect[3])
      links.push({
        x0: Math.min(x0, x1),
        y0: Math.min(y0, y1),
        x1: Math.max(x0, x1),
        y1: Math.max(y0, y1),
        url: a.url,
      })
    }
  } catch {
    // No links
  }

  return {
    index,
    width: viewport.width,
    height: viewport.height,
    runs,
    rules,
    boxes,
    images,
    links,
    drawings,
  }
}

/**
 * pdf.js joins text in the same font into one piece even when its colour
 * changes or only part of it is underlined. Split it again where that
 * happens, using where each character was drawn.
 */
export function splitRun(run: TextRun, spans: ShowSpan[], rules: Rule[]): TextRun[] {
  const { x, w, y, size, text } = run
  if (w <= 0 || text.length < 2) return [run]
  const near = spans.filter(
    (s) => Math.abs(s.y - y) <= size * 0.35 && s.x1 > x - 0.5 && s.x0 < x + w + 0.5,
  )
  const lines = rules.filter(
    (r) =>
      r.dir === 'h' &&
      r.y0 - y > -size * 0.5 &&
      r.y0 - y < size * 0.3 &&
      r.x1 > x + 1 &&
      r.x0 < x + w - 1,
  )
  const colours = new Set(near.map((s) => s.color))
  const partLines = lines.some((r) => r.x0 > x + 1 || r.x1 < x + w - 1)
  if (colours.size < 2 && !partLines) return [run]
  // Line up the drawn characters with the text's characters
  const glyphs: (Glyph & { color: string })[] = near
    .flatMap((s) => s.glyphs.map((g) => ({ ...g, color: s.color })))
    .filter((g) => g.x0 >= x - 1 && g.x1 <= x + w + 1)
    .sort((a, b) => a.x0 - b.x0)
  const at: { x0: number; x1: number; color: string }[] = []
  let gi = 0
  for (let i = 0; i < text.length;) {
    if (!text[i].trim()) {
      const prev = at.at(-1)
      at.push({ x0: prev?.x1 ?? x, x1: prev?.x1 ?? x, color: prev?.color ?? run.color })
      i++
      continue
    }
    const g = glyphs[gi++]
    if (!g) return [run]
    const u = g.u.normalize('NFKC').replace(/\s/g, '')
    const piece = text.slice(i, i + u.length).normalize('NFKC')
    if (u.length === 0 || piece !== u) return [run]
    for (let k = 0; k < u.length; k++) at.push({ x0: g.x0, x1: g.x1, color: g.color })
    i += u.length
  }
  const under = (c: { x0: number; x1: number }) =>
    lines.some((r) => r.x0 <= (c.x0 + c.x1) / 2 && r.x1 >= (c.x0 + c.x1) / 2)
  const key = (i: number) => (text[i].trim() ? `${at[i].color}|${under(at[i])}` : null)
  const out: TextRun[] = []
  let start = 0
  let current = key(0)
  for (let i = 1; i <= text.length; i++) {
    const k = i < text.length ? key(i) : 'end'
    if (k === null || k === current) continue
    if (current === null) {
      current = k
      continue
    }
    // Spaces between two styles go with the piece before them, unless it's underlined
    let end = i
    if (current.endsWith('|true')) while (end > start + 1 && !text[end - 1].trim()) end--
    const piece = text.slice(start, end)
    const x0 = at[start].x0
    const x1 = end < text.length ? at[end].x0 : x + w
    out.push({ ...run, text: piece, x: x0, w: Math.max(0, x1 - x0), color: at[start].color })
    start = end
    current = k
  }
  return out.length > 1 ? out : [run]
}
