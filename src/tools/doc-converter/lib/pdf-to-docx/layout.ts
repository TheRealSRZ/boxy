/**
 * Rebuilds a Word document from what was read off each PDF page: text pieces
 * become lines, lines become paragraphs with their alignment, indents and
 * spacing, and repeated lines at the top and bottom of pages become the header
 * and footer. Lists, headings, tables and pictures are found along the way.
 * Pure functions with no DOM, so they're unit tested.
 */
import {
  contains,
  median,
  mode,
  type Block,
  type Cell,
  type DocModel,
  type Inline,
  type ListDef,
  type ListKind,
  type Margins,
  type PageData,
  type PageImage,
  type Paragraph,
  type Rect,
  type Rule,
  type Run,
  type Section,
  type Table,
  type TabStop,
  type TextRun,
} from './model'
import { findTables, mergeRules, type Grid } from './tables'

export interface LayoutOptions {
  /** Start each PDF page on a new page */
  pageBreaks: boolean
  /** Keep the PDF's line breaks inside paragraphs */
  keepLines: boolean
  headersFooters: boolean
  tables: boolean
  lists: boolean
  headings: boolean
  images: boolean
  colors: boolean
  links: boolean
  /** Use this font for all text instead of the PDF's fonts */
  font: string
}

export const DEFAULT_LAYOUT: LayoutOptions = {
  pageBreaks: true,
  keepLines: false,
  headersFooters: true,
  tables: true,
  lists: true,
  headings: true,
  images: true,
  colors: true,
  links: true,
  font: '',
}

/** Word's single line height for a font, as a multiple of its size */
function lineFactor(family: string): number {
  const f = family.toLowerCase()
  if (f.includes('calibri') || f.includes('carlito')) return 1.22
  if (f.includes('cambria') || f.includes('caladea')) return 1.17
  if (f.includes('verdana') || f.includes('tahoma') || f.includes('segoe')) return 1.21
  if (f.includes('courier')) return 1.13
  if (f.includes('georgia')) return 1.14
  if (f.includes('aptos')) return 1.2
  return 1.15
}

// ---- Lines ----

export interface Line extends Rect {
  runs: TextRun[]
  /** Baseline of the main text */
  y: number
  size: number
  font: string
  bold: boolean
}

function runTop(r: TextRun): number {
  return r.y - r.size * 0.8
}

function runBottom(r: TextRun): number {
  return r.y + r.size * 0.22
}

/** Group text pieces that sit on the same baseline into lines */
export function buildLines(runs: TextRun[]): Line[] {
  const sorted = runs.slice().sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: { runs: TextRun[]; top: number; bottom: number }[] = []
  for (const r of sorted) {
    const top = runTop(r)
    const bottom = runBottom(r)
    let target: (typeof lines)[number] | undefined
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) {
      const l = lines[i]
      const ov = Math.min(l.bottom, bottom) - Math.max(l.top, top)
      const minH = Math.min(l.bottom - l.top, bottom - top)
      if (
        ov > minH * 0.55 &&
        !l.runs.some(
          (o) => o.x < r.x + r.w - 0.5 && r.x < o.x + o.w - 0.5 && o.text.trim() && r.text.trim(),
        )
      ) {
        target = l
        break
      }
    }
    if (target) {
      target.runs.push(r)
      target.top = Math.min(target.top, top)
      target.bottom = Math.max(target.bottom, bottom)
    } else lines.push({ runs: [r], top, bottom })
  }
  return lines
    .map((l) => {
      const rs = l.runs.sort((a, b) => a.x - b.x)
      // The main style is the one with the most characters
      const weight = new Map<TextRun, number>()
      for (const r of rs) weight.set(r, r.text.trim().length)
      const main = rs.reduce((a, b) => ((weight.get(b) ?? 0) > (weight.get(a) ?? 0) ? b : a))
      const visible = rs.filter((r) => r.text.trim())
      return {
        runs: rs,
        x0: Math.min(...visible.map((r) => r.x), rs[0].x),
        x1: Math.max(...visible.map((r) => r.x + r.w), rs[0].x + rs[0].w),
        y0: l.top,
        y1: l.bottom,
        y: main.y,
        size: main.size,
        font: main.font.family,
        bold: visible.every((r) => r.font.bold),
      }
    })
    .filter((l) => l.runs.some((r) => r.text.trim()))
    .sort((a, b) => a.y - b.y || a.x0 - b.x0)
}

function lineText(l: Line): string {
  return l.runs.map((r) => r.text).join('')
}

// ---- Columns ----

interface Zone {
  x0: number
  x1: number
}

export interface Gutter {
  left: number
  right: number
  /** Baselines (rounded) of rows that run across both columns, like a title */
  across: Set<number>
}

const rowKey = (r: TextRun) => Math.round(r.y / 2)

/**
 * A gap down the middle of the page that the text on many rows in a row
 * doesn't cross: a two-column layout. Rows above or below that do cross it,
 * like a title, span both columns.
 */
export function findGutter(runs: TextRun[], width: number): Gutter | null {
  const body = runs.filter((r) => r.text.trim())
  if (body.length < 20) return null
  const keys = [...new Set(body.map(rowKey))].sort((a, b) => a - b)
  if (keys.length < 10) return null
  const rowOf = new Map(keys.map((k, i) => [k, i]))
  const step = 2
  const bins = Math.ceil(width / step) + 1
  // For each 2pt-wide strip, which rows have text over it
  const crossing: Uint8Array[] = Array.from({ length: bins }, () => new Uint8Array(keys.length))
  for (const r of body) {
    const row = rowOf.get(rowKey(r))!
    const from = Math.max(0, Math.floor(r.x / step))
    const to = Math.min(bins - 1, Math.floor((r.x + r.w) / step))
    for (let x = from; x <= to; x++) crossing[x][row] = 1
  }
  const lo = Math.floor((width * 0.3) / step)
  const hi = Math.ceil((width * 0.7) / step)
  const band = 4
  let best: { from: number; to: number; score: number; start: number; end: number } | null = null
  for (let i = lo; i + band <= hi; i++) {
    // Longest stretch of rows with nothing over this strip
    let run = 0
    let bestRun = 0
    let end = -1
    for (let row = 0; row < keys.length; row++) {
      let hit = 0
      for (let x = i; x < i + band; x++) hit |= crossing[x][row]
      run = hit ? 0 : run + 1
      if (run > bestRun) {
        bestRun = run
        end = row
      }
    }
    if (!best || bestRun > best.score)
      best = { from: i, to: i + band, score: bestRun, start: end - bestRun + 1, end }
    else if (bestRun === best.score && i === best.to - band + 1) best.to = i + band
  }
  if (!best || best.score < Math.max(8, keys.length * 0.35)) return null
  const left = best.from * step
  const right = best.to * step
  // Both columns need text in that stretch
  const inStretch = body.filter((r) => {
    const row = rowOf.get(rowKey(r))!
    return row >= best!.start && row <= best!.end
  })
  const l = inStretch.filter((r) => r.x + r.w <= left + 1).length
  const rr = inStretch.filter((r) => r.x >= right - 1).length
  if (l < inStretch.length * 0.2 || rr < inStretch.length * 0.2) return null
  // Widen the gap to the real edges of the columns
  const leftEdge = Math.max(...inStretch.filter((r) => r.x + r.w <= left + 1).map((r) => r.x + r.w))
  const rightEdge = Math.min(...inStretch.filter((r) => r.x >= right - 1).map((r) => r.x))
  // Real columns are full of text: most of their lines run close to the column's far edge.
  // Short table cells or lists side by side are not columns.
  const full = (side: TextRun[], edge: (rs: TextRun[]) => number, far: number, near: number) => {
    const rows = new Map<number, TextRun[]>()
    for (const r of side) rows.set(rowKey(r), [...(rows.get(rowKey(r)) ?? []), r])
    const reach = Math.abs(far - near) * 0.25
    let n = 0
    for (const rs of rows.values()) if (Math.abs(edge(rs) - far) <= reach) n++
    return n >= rows.size * 0.5
  }
  const leftSide = inStretch.filter((r) => r.x + r.w <= left + 1)
  const rightSide = inStretch.filter((r) => r.x >= right - 1)
  const leftStart = Math.min(...leftSide.map((r) => r.x))
  const rightEnd = Math.max(...rightSide.map((r) => r.x + r.w))
  if (
    !full(leftSide, (rs) => Math.max(...rs.map((r) => r.x + r.w)), leftEdge, leftStart) ||
    !full(rightSide, (rs) => Math.max(...rs.map((r) => r.x + r.w)), rightEnd, rightEdge)
  )
    return null
  const across = new Set<number>()
  for (const r of body) {
    if (r.x < rightEdge - 1 && r.x + r.w > leftEdge + 1) across.add(rowKey(r))
  }
  return { left: leftEdge, right: rightEdge, across }
}

// ---- Header and footer ----

interface PageLines {
  page: PageData
  lines: Line[]
  images: PageImage[]
}

function normalize(text: string): string {
  return text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase()
}

interface Repeated {
  header: Set<Line>
  footer: Set<Line>
  headerImages: Set<PageImage>
  footerImages: Set<PageImage>
  /** Example lines and pictures, from one page, to build the header and footer from */
  headerSample: { lines: Line[]; images: PageImage[]; page: number } | null
  footerSample: { lines: Line[]; images: PageImage[]; page: number } | null
  titlePage: boolean
}

function findRepeated(pages: PageLines[]): Repeated {
  const out: Repeated = {
    header: new Set(),
    footer: new Set(),
    headerImages: new Set(),
    footerImages: new Set(),
    headerSample: null,
    footerSample: null,
    titlePage: false,
  }
  if (pages.length < 2) return out
  const need = pages.length === 2 ? 2 : Math.max(2, Math.ceil(pages.length * 0.5))
  const keyOf = (l: Line, h: number) => {
    const t = normalize(lineText(l))
    const band = l.y < h / 2 ? 'top' : 'bottom'
    // Page numbers move between left and right on facing pages, so only their height counts
    return t === '#' || /^(page )?#( of #)?$/.test(t) || /^- # -$/.test(t)
      ? `${band}|num|${Math.round(l.y / 6)}`
      : `${band}|${t}|${Math.round(l.y / 4)}`
  }
  const counts = new Map<string, Set<number>>()
  for (const p of pages) {
    const h = p.page.height
    for (const l of p.lines) {
      if (l.y1 > h * 0.14 && l.y0 < h * 0.86) continue
      const k = keyOf(l, h)
      counts.set(k, (counts.get(k) ?? new Set()).add(p.page.index))
    }
  }
  const repeated = new Set([...counts].filter(([, s]) => s.size >= need).map(([k]) => k))
  if (!repeated.size) return out
  const imgCounts = new Map<string, number>()
  for (const p of pages)
    for (const im of p.images) {
      const h = p.page.height
      if (im.y1 > h * 0.16 && im.y0 < h * 0.84) continue
      const k = `${im.key}|${Math.round(im.x0 / 4)}|${Math.round(im.y0 / 4)}`
      imgCounts.set(k, (imgCounts.get(k) ?? 0) + 1)
    }
  let firstHas = false
  for (const p of pages) {
    const h = p.page.height
    const head: Line[] = []
    const foot: Line[] = []
    for (const l of p.lines) {
      if (l.y1 > h * 0.14 && l.y0 < h * 0.86) continue
      if (!repeated.has(keyOf(l, h))) continue
      if (l.y < h / 2) {
        out.header.add(l)
        head.push(l)
      } else {
        out.footer.add(l)
        foot.push(l)
      }
    }
    const headImg: PageImage[] = []
    const footImg: PageImage[] = []
    for (const im of p.images) {
      if (im.y1 > h * 0.16 && im.y0 < h * 0.84) continue
      const k = `${im.key}|${Math.round(im.x0 / 4)}|${Math.round(im.y0 / 4)}`
      if ((imgCounts.get(k) ?? 0) < need) continue
      if (im.y0 < h / 2) {
        out.headerImages.add(im)
        headImg.push(im)
      } else {
        out.footerImages.add(im)
        footImg.push(im)
      }
    }
    if (p.page.index === pages[0].page.index) firstHas = head.length + foot.length > 0
    if (
      (head.length || headImg.length) &&
      (!out.headerSample || out.headerSample.page === pages[0].page.index)
    )
      out.headerSample = { lines: head, images: headImg, page: p.page.index }
    if (
      (foot.length || footImg.length) &&
      (!out.footerSample || out.footerSample.page === pages[0].page.index)
    )
      out.footerSample = { lines: foot, images: footImg, page: p.page.index }
  }
  out.titlePage = !firstHas && pages.length > 2
  return out
}

// ---- Inline text ----

interface Decor {
  rules: Rule[]
  boxes: { x0: number; x1: number; y0: number; y1: number; fill: string }[]
  links: { x0: number; x1: number; y0: number; y1: number; url: string }[]
}

function styleKey(r: Run): string {
  return [
    r.font,
    r.size,
    r.bold,
    r.italic,
    r.underline,
    r.strike,
    r.color,
    r.shade,
    r.vertAlign,
    r.link,
  ].join('|')
}

function toRun(t: TextRun, line: Line, decor: Decor, opts: LayoutOptions): Run {
  const run: Run = {
    text: t.text,
    font: opts.font || t.font.family,
    size: Math.round(t.size * 2) / 2,
    bold: t.font.bold,
    italic: t.font.italic,
    underline: false,
    strike: false,
    color: opts.colors && !t.invisible ? t.color : '000000',
  }
  // Raised or lowered smaller text
  if (t.size < line.size * 0.9) {
    if (t.y < line.y - line.size * 0.15) run.vertAlign = 'superscript'
    else if (t.y > line.y + line.size * 0.08) run.vertAlign = 'subscript'
    if (run.vertAlign) run.size = Math.round(line.size * 2) / 2
  }
  const x0 = t.x
  const x1 = t.x + t.w
  if (t.w > 0 && t.text.trim()) {
    for (const r of decor.rules) {
      if (r.dir !== 'h' || r.width > Math.max(1.6, t.size * 0.12)) continue
      const ov = Math.min(r.x1, x1) - Math.max(r.x0, x0)
      if (ov < (x1 - x0) * 0.7) continue
      const dy = r.y0 - t.y
      if (dy > -0.5 && dy < t.size * 0.3) run.underline = true
      else if (dy < -t.size * 0.15 && dy > -t.size * 0.5) run.strike = true
    }
    if (opts.colors) {
      const cy = t.y - t.size * 0.3
      const box = decor.boxes.find(
        (b) =>
          b.x0 <= x0 + 1 &&
          b.x1 >= x1 - 1 &&
          b.y0 <= cy &&
          b.y1 >= cy &&
          b.y1 - b.y0 < t.size * 2.6,
      )
      if (box) run.shade = box.fill
    }
  }
  if (opts.links) {
    const cx = (x0 + x1) / 2
    const cy = t.y - t.size * 0.3
    const link = decor.links.find((l) => contains(l, cx, cy, 1))
    if (link) run.link = link.url
  }
  return run
}

/** The text of one line as runs, with spaces and tabs where the PDF left gaps */
function lineInlines(
  line: Line,
  zone: Zone,
  decor: Decor,
  opts: LayoutOptions,
  tabs: TabStop[],
): Inline[] {
  const out: Inline[] = []
  let prevEnd: number | null = null
  let prevText = ''
  for (const t of line.runs) {
    if (prevEnd !== null) {
      const gap = t.x - prevEnd
      const size = Math.min(t.size, line.size)
      if (gap > size * 2.2 && t.text.trim()) {
        // A wide gap is a tab: line it up where the PDF put the next text
        out.push({ kind: 'tab' })
        const pos = Math.round(t.x - zone.x0)
        if (!tabs.some((s) => Math.abs(s.pos - pos) < 3)) tabs.push({ pos, align: 'left' })
      } else if (gap > size * 0.12 && !/\s$/.test(prevText) && !/^\s/.test(t.text)) {
        out.push({ kind: 'text', ...toRun(t, line, decor, opts), text: ' ' })
      }
    }
    let text = t.text
    if (out.at(-1)?.kind === 'tab') text = text.replace(/^\s+/, '')
    out.push({ kind: 'text', ...toRun(t, line, decor, opts), text })
    prevEnd = t.x + t.w
    prevText = t.text
  }
  return out
}

/** Join neighbouring runs that look the same */
function compact(inlines: Inline[]): Inline[] {
  const out: Inline[] = []
  for (const i of inlines) {
    const last = out.at(-1)
    if (i.kind === 'text' && last?.kind === 'text' && styleKey(last) === styleKey(i))
      out[out.length - 1] = { ...last, text: last.text + i.text }
    else if (
      i.kind === 'text' &&
      i.text === ' ' &&
      last?.kind === 'text' &&
      !last.underline &&
      !last.shade &&
      !last.link
    )
      out[out.length - 1] = { ...last, text: last.text + ' ' }
    else out.push(i)
  }
  return out
}

// ---- Paragraphs ----

interface ParaDraft {
  lines: Line[]
  zone: Zone
}

function isListStart(line: Line): boolean {
  return Boolean(listMarker(lineText(line)))
}

/** Split a run of lines into paragraphs */
function groupParagraphs(lines: Line[], zone: Zone): ParaDraft[] {
  const out: ParaDraft[] = []
  let cur: ParaDraft | null = null
  const zoneW = zone.x1 - zone.x0
  for (const line of lines) {
    if (!cur) {
      cur = { lines: [line], zone }
      out.push(cur)
      continue
    }
    const prev = cur.lines[cur.lines.length - 1]
    const pitch = line.y - prev.y
    const pitches = cur.lines.slice(1).map((l, i) => l.y - cur!.lines[i].y)
    const usual = pitches.length ? median(pitches) : Math.max(prev.size, line.size) * 1.3
    const prevCentered =
      Math.abs((prev.x0 + prev.x1) / 2 - (zone.x0 + zone.x1) / 2) < 4 && prev.x0 > zone.x0 + 8
    const lineCentered =
      Math.abs((line.x0 + line.x1) / 2 - (zone.x0 + zone.x1) / 2) < 4 && line.x0 > zone.x0 + 8
    const restX0 = cur.lines.length >= 2 ? cur.lines[1].x0 : null
    let split =
      pitch <= 0 ||
      pitch > usual * 1.3 + 1 ||
      pitch > Math.max(prev.size, line.size) * 2.1 ||
      Math.abs(line.size - prev.size) > prev.size * 0.12 ||
      prev.bold !== line.bold ||
      isListStart(line)
    if (!split) {
      if (prevCentered && lineCentered) split = false
      else if (prevCentered !== lineCentered) split = true
      else if (prev.x1 < zone.x1 - Math.max(prev.size * 4, zoneW * 0.15)) split = true
      else if (restX0 !== null && Math.abs(line.x0 - restX0) > 2.5) split = true
      else if (restX0 === null && line.x0 > prev.x0 + 2) split = true
      else if (
        restX0 === null &&
        line.x0 < prev.x0 - 2 &&
        !isListStart(prev) &&
        prev.x0 - line.x0 > prev.size * 6
      )
        split = true
    }
    if (split) {
      cur = { lines: [line], zone }
      out.push(cur)
    } else cur.lines.push(line)
  }
  return out
}

function alignOf(d: ParaDraft): Paragraph['align'] {
  const { lines, zone } = d
  const mid = (zone.x0 + zone.x1) / 2
  const center = (l: Line) => (l.x0 + l.x1) / 2
  if (lines.length === 1) {
    const l = lines[0]
    if (Math.abs(center(l) - mid) < 4 && l.x0 > zone.x0 + 10) return 'center'
    if (Math.abs(l.x1 - zone.x1) < 3 && l.x0 > zone.x0 + (zone.x1 - zone.x0) * 0.3) return 'right'
    return 'left'
  }
  const body = lines.slice(0, -1)
  const rightEdge = Math.max(...lines.map((l) => l.x1))
  // One full line proves nothing unless it reaches the margin
  const evenRight =
    body.length > 1
      ? body.every((l) => Math.abs(l.x1 - rightEdge) < 1.6)
      : Math.abs(body[0].x1 - zone.x1) < 2.5
  if (evenRight) {
    if (
      lines.every((l) => Math.abs(l.x0 - lines[lines.length > 1 ? 1 : 0].x0) < 2 || l === lines[0])
    )
      return lines.length > 1 &&
        Math.abs(lines[lines.length - 1].x1 - rightEdge) < 1.6 &&
        lines.every((l) => Math.abs(l.x0 - lines[0].x0) > 2)
        ? 'right'
        : 'both'
  }
  if (lines.every((l) => Math.abs(center(l) - mid) < 4) && lines.some((l) => l.x0 > zone.x0 + 8))
    return 'center'
  if (lines.every((l) => Math.abs(l.x1 - zone.x1) < 3)) return 'right'
  return 'left'
}

// ---- Lists ----

const BULLETS = '•●○◦▪■□▫‣⁃∙·–—*➢➤►✓✔❖♦◆◇-\uf0a7\uf0b7\uf0d8\uf076\uf0fc\uf06e\uf0a8\uf0e0\uf0b2'

interface Marker {
  kind: ListKind
  value: number
  prefix: string
  suffix: string
  /** Length of the marker text, with the space after it */
  length: number
}

function romanValue(s: string): number {
  const map: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 }
  let total = 0
  const t = s.toLowerCase()
  for (let i = 0; i < t.length; i++) {
    const v = map[t[i]]
    const next = map[t[i + 1]] ?? 0
    total += v < next ? -v : v
  }
  return total
}

export function listMarker(text: string): Marker | null {
  const t = text.replace(/^\s+/, '')
  const lead = text.length - t.length
  const b = t.match(new RegExp(`^([${BULLETS.replace(/[-\]\\^]/g, '\\$&')}])(\\s+|$)`))
  if (b) {
    const ch = /[\uf000-\uf0ff]/.test(b[1])
      ? b[1] === '\uf0a7'
        ? '▪'
        : b[1] === '\uf06f'
          ? 'o'
          : '•'
      : b[1]
    if ((ch === '-' || ch === '*' || ch === '–' || ch === '—') && !b[2]) return null
    return {
      kind: 'bullet',
      value: 1,
      prefix: ch === '·' || ch === '∙' ? '•' : ch,
      suffix: '',
      length: lead + b[0].length,
    }
  }
  const n = t.match(/^(\(?)(\d{1,3}|[a-z]|[A-Z]|[ivxlc]{1,5}|[IVXLC]{1,5})([.)])(\s+|$)/)
  if (!n) return null
  if (n[1] === '(' && n[3] !== ')') return null
  // "1.5 metres" is not a list
  if (/^\d/.test(n[2]) && /^\d/.test(t.slice(n[0].length))) return null
  const v = n[2]
  let kind: ListKind
  let value: number
  if (/^\d+$/.test(v)) {
    kind = 'decimal'
    value = Number(v)
  } else if (/^[ivxlc]+$/.test(v) && (v.length > 1 || v === 'i' || v === 'v' || v === 'x')) {
    kind = 'lowerRoman'
    value = romanValue(v)
  } else if (/^[IVXLC]+$/.test(v) && (v.length > 1 || v === 'I' || v === 'V' || v === 'X')) {
    kind = 'upperRoman'
    value = romanValue(v)
  } else if (/^[a-z]$/.test(v)) {
    kind = 'lowerLetter'
    value = v.charCodeAt(0) - 96
  } else if (/^[A-Z]$/.test(v)) {
    kind = 'upperLetter'
    value = v.charCodeAt(0) - 64
  } else return null
  if (!n[4] && t.length > n[0].length) return null
  return { kind, value, prefix: n[1], suffix: n[3], length: lead + n[0].length }
}

/** Remove the first `count` characters from the text inlines */
function stripChars(inlines: Inline[], count: number): Inline[] {
  let left = count
  const out: Inline[] = []
  for (const i of inlines) {
    if (left > 0 && i.kind === 'text') {
      if (i.text.length <= left) {
        left -= i.text.length
        continue
      }
      out.push({ ...i, text: i.text.slice(left).replace(/^\s+/, '') })
      left = 0
    } else if (left > 0 && i.kind === 'tab' && out.length === 0) {
      continue
    } else {
      if (left > 0) left = 0
      out.push(i)
    }
  }
  while (out[0]?.kind === 'tab') out.shift()
  return out
}

// ---- Building it all ----

interface BuiltPara {
  para: Paragraph
  draft: ParaDraft
  size: number
}

function paragraphFrom(d: ParaDraft, decor: Decor, opts: LayoutOptions): BuiltPara {
  const tabs: TabStop[] = []
  const inlines: Inline[] = []
  d.lines.forEach((line, i) => {
    const parts = lineInlines(line, d.zone, decor, opts, tabs)
    if (i > 0) {
      const last = inlines.at(-1)
      if (opts.keepLines) inlines.push({ kind: 'break' })
      else if (last?.kind === 'text') {
        const first = parts.find((p) => p.kind === 'text')
        // Join words split with a hyphen at the end of a line
        if (/[a-z]-$/i.test(last.text) && first?.kind === 'text' && /^[a-z]/.test(first.text))
          inlines[inlines.length - 1] = { ...last, text: last.text.slice(0, -1) }
        else if (!/\s$/.test(last.text))
          inlines.push({ ...last, text: ' ', underline: false, shade: undefined, link: undefined })
      }
    }
    inlines.push(...parts)
  })
  const align = alignOf(d)
  const first = d.lines[0]
  const rest = d.lines.length > 1 ? d.lines[1] : first
  const size = median(d.lines.map((l) => l.size))
  const pitches = d.lines.slice(1).map((l, i) => l.y - d.lines[i].y)
  const factor = lineFactor(opts.font || first.font)
  let lineMultiple = pitches.length ? median(pitches) / (size * factor) : 0
  if (lineMultiple) {
    lineMultiple = Math.min(3, Math.max(0.8, lineMultiple))
    for (const snap of [1, 1.15, 1.5, 2])
      if (Math.abs(lineMultiple - snap) < 0.04) lineMultiple = snap
  }
  const indented = align === 'left' || align === 'both'
  const para: Paragraph = {
    type: 'p',
    inlines: compact(inlines),
    align,
    indentLeft: indented ? Math.max(0, Math.round(rest.x0 - d.zone.x0)) : 0,
    indentRight: 0,
    firstLine: indented ? Math.round(first.x0 - rest.x0) : 0,
    spaceBefore: 0,
    spaceAfter: 0,
    lineMultiple,
    tabs: tabs.length ? tabs.sort((a, b) => a.pos - b.pos) : undefined,
  }
  if (align === 'right' || align === 'center') {
    para.indentLeft = 0
    para.firstLine = 0
  }
  return { para, draft: d, size }
}

interface FlowItem {
  top: number
  bottom: number
  kind: 'lines' | 'image' | 'table'
  lines?: Line[]
  image?: PageImage
  grid?: Grid
}

/**
 * Lines, pictures and tables in reading order. In two columns, the left
 * column is read before the right, between the parts that run across both.
 */
function orderItems(
  lines: Line[],
  images: PageImage[],
  grids: Grid[],
  gutter: Gutter | null,
  zone: Zone,
): (FlowItem & { zone: Zone })[] {
  type Item = FlowItem & { zone: Zone }
  const left = gutter ? { x0: zone.x0, x1: gutter.left } : zone
  const right = gutter ? { x0: gutter.right, x1: zone.x1 } : zone
  const zoneOf = (x0: number, x1: number): Zone => {
    if (!gutter) return zone
    if (x1 <= gutter.left + 4) return left
    if (x0 >= gutter.right - 4) return right
    return zone
  }
  const items: Item[] = [
    ...lines.map((l) => ({
      top: l.y0,
      bottom: l.y1,
      kind: 'lines' as const,
      lines: [l],
      zone: zoneOf(l.x0, l.x1),
    })),
    ...images.map((im) => ({
      top: im.y0,
      bottom: im.y1,
      kind: 'image' as const,
      image: im,
      zone: zoneOf(im.x0, im.x1),
    })),
    ...grids.map((g) => ({
      top: g.rect.y0,
      bottom: g.rect.y1,
      kind: 'table' as const,
      grid: g,
      zone: zoneOf(g.rect.x0, g.rect.x1),
    })),
  ]
  const byTop = (a: Item, b: Item) => a.top - b.top || (a.lines?.[0].y ?? 0) - (b.lines?.[0].y ?? 0)
  let order: Item[]
  if (!gutter) order = items.sort(byTop)
  else {
    const wide = items.filter((i) => i.zone === zone).sort(byTop)
    const cols = items.filter((i) => i.zone !== zone)
    order = []
    let from = -Infinity
    for (const sep of [...wide, null]) {
      const to = sep ? sep.top : Infinity
      const between = cols.filter((c) => c.top >= from && c.top < to)
      order.push(...between.filter((c) => c.zone === left).sort(byTop))
      order.push(...between.filter((c) => c.zone === right).sort(byTop))
      if (sep) {
        order.push(sep)
        from = sep.top
      }
    }
  }
  // Neighbouring lines in the same place become one run of lines, to split into paragraphs
  const out: Item[] = []
  for (const it of order) {
    const last = out.at(-1)
    if (last && it.kind === 'lines' && last.kind === 'lines' && last.zone === it.zone)
      last.lines = [...last.lines!, ...it.lines!]
    else out.push({ ...it, lines: it.lines?.slice() })
  }
  return out
}

function cellBlocks(grid: Grid, runs: TextRun[], decor: Decor, opts: LayoutOptions): Table {
  const colWidths = grid.xs.slice(1).map((x, i) => Math.max(4, x - grid.xs[i]))
  const rows: Table['rows'] = []
  const nRows = grid.ys.length - 1
  for (let r = 0; r < nRows; r++) {
    const cells: Cell[] = []
    for (const gc of grid.cells.filter((c) => c.r0 <= r && c.r1 >= r).sort((a, b) => a.c0 - b.c0)) {
      const colSpan = gc.c1 - gc.c0 + 1
      if (gc.r0 < r) {
        cells.push({
          blocks: [],
          colSpan,
          vMerge: 'continue',
          borders: gc.borders,
          vAlign: 'top',
          shade: gc.shade,
        })
        continue
      }
      const inside = runs.filter((t) => contains(gc.rect, t.x + t.w / 2, t.y - t.size * 0.3, 0.5))
      const lines = buildLines(inside)
      const pad = 2
      const zone = { x0: gc.rect.x0 + pad, x1: gc.rect.x1 - pad }
      const paras = groupParagraphs(lines, zone).map((d) => paragraphFrom(d, decor, opts).para)
      let vAlign: Cell['vAlign'] = 'top'
      if (lines.length) {
        const top = lines[0].y0 - gc.rect.y0
        const bottom = gc.rect.y1 - lines[lines.length - 1].y1
        if (top > 6 && Math.abs(top - bottom) < Math.max(3, (top + bottom) * 0.25))
          vAlign = 'center'
        else if (top > bottom + 8) vAlign = 'bottom'
      }
      // Spacing between paragraphs inside the cell
      paras.forEach((p, i) => {
        p.indentLeft = Math.max(0, p.indentLeft - 2)
        if (i > 0) {
          const prevLines = lines.filter((l) => l.y <= lines[0].y)
          void prevLines
        }
      })
      cells.push({
        blocks: paras.length ? paras : [emptyParagraph()],
        colSpan,
        vMerge: gc.r1 > gc.r0 ? 'restart' : undefined,
        shade: gc.shade,
        borders: gc.borders,
        vAlign,
      })
    }
    rows.push({ height: grid.ys[r + 1] - grid.ys[r], cells })
  }
  return { type: 'table', colWidths, rows, indent: 0, spaceBefore: 0 }
}

function emptyParagraph(): Paragraph {
  return {
    type: 'p',
    inlines: [],
    align: 'left',
    indentLeft: 0,
    indentRight: 0,
    firstLine: 0,
    spaceBefore: 0,
    spaceAfter: 0,
    lineMultiple: 0,
  }
}

function imageParagraph(image: PageImage, zone: Zone): Paragraph {
  const w = image.x1 - image.x0
  const h = image.y1 - image.y0
  const mid = (zone.x0 + zone.x1) / 2
  const centered = Math.abs((image.x0 + image.x1) / 2 - mid) < 6
  const right = !centered && Math.abs(image.x1 - zone.x1) < 6
  return {
    ...emptyParagraph(),
    inlines: [{ kind: 'image', image, w, h }],
    align: centered ? 'center' : right ? 'right' : 'left',
    indentLeft: centered || right ? 0 : Math.max(0, Math.round(image.x0 - zone.x0)),
    lineMultiple: 1,
  }
}

/** Header or footer paragraphs, with page numbers turned into fields */
function headerFooterParas(
  sample: { lines: Line[]; images: PageImage[]; page: number },
  margins: Zone,
  pageCount: number,
  decor: Decor,
  opts: LayoutOptions,
): Paragraph[] {
  const items: FlowItem[] = [
    ...sample.lines.map((l) => ({ top: l.y0, bottom: l.y1, kind: 'lines' as const, lines: [l] })),
    ...sample.images.map((im) => ({
      top: im.y0,
      bottom: im.y1,
      kind: 'image' as const,
      image: im,
    })),
  ].sort((a, b) => a.top - b.top)
  // Lines at the same height (left text, right page number) share one paragraph with tabs
  const merged: FlowItem[] = []
  for (const it of items) {
    const last = merged.at(-1)
    if (
      last &&
      it.kind === 'lines' &&
      last.kind === 'lines' &&
      Math.abs(it.lines![0].y - last.lines![0].y) < 2
    )
      last.lines![0] = {
        ...last.lines![0],
        runs: [...last.lines![0].runs, ...it.lines![0].runs].sort((a, b) => a.x - b.x),
        x1: Math.max(last.lines![0].x1, it.lines![0].x1),
      }
    else merged.push({ ...it, lines: it.lines?.slice() })
  }
  const width = margins.x1 - margins.x0
  const pageNo = String(sample.page + 1)
  const out: Paragraph[] = []
  for (const it of merged) {
    if (it.kind === 'image') {
      out.push(imageParagraph(it.image!, margins))
      continue
    }
    const line = it.lines![0]
    const built = paragraphFrom({ lines: [line], zone: margins }, decor, {
      ...opts,
      keepLines: false,
    })
    const p = built.para
    // Pieces far apart go to centre and right tab stops, which keep working if the margins change
    if (p.tabs?.length) {
      p.tabs = p.tabs.map((t) => {
        const run = line.runs.find((r) => Math.abs(r.x - margins.x0 - t.pos) < 3)
        const end = run ? run.x + run.w - margins.x0 : t.pos
        if (Math.abs(end - width) < 8) return { pos: Math.round(width), align: 'right' }
        if (Math.abs(t.pos + (end - t.pos) / 2 - width / 2) < 10)
          return { pos: Math.round(width / 2), align: 'center' }
        return t
      })
    }
    // Page numbers become fields so they count up on every page
    const inl: Inline[] = []
    for (const i of p.inlines) {
      if (i.kind !== 'text') {
        inl.push(i)
        continue
      }
      const parts = i.text.split(/(\d+)/)
      parts.forEach((part, k) => {
        if (!part) return
        const run = { ...i, text: part }
        // "of 12" or "/ 12" after the page number is the page count, even on the last page
        if (
          k % 2 === 1 &&
          k > 1 &&
          part === String(pageCount) &&
          /(?:\bof|\/)\s*$/i.test(parts[k - 1] ?? '')
        )
          inl.push({ kind: 'field', field: 'NUMPAGES', run })
        else if (k % 2 === 1 && part === pageNo) inl.push({ kind: 'field', field: 'PAGE', run })
        else inl.push({ ...run, kind: 'text' })
      })
    }
    p.inlines = inl
    p.spaceBefore = 0
    out.push(p)
  }
  return out
}

/** Areas to keep as pictures: drawings, and pictures with text printed over them */
export function pictureRegions(page: PageData): Rect[] {
  const area = page.width * page.height
  const raw = page.drawings.filter((d) => (d.x1 - d.x0) * (d.y1 - d.y0) < area * 0.6)
  // Merge overlapping or nearby drawing pieces into one area
  const regions: Rect[] = []
  for (const d of raw.sort((a, b) => a.y0 - b.y0)) {
    const near = regions.find(
      (r) => d.x0 <= r.x1 + 6 && d.x1 >= r.x0 - 6 && d.y0 <= r.y1 + 6 && d.y1 >= r.y0 - 6,
    )
    if (near) {
      near.x0 = Math.min(near.x0, d.x0)
      near.y0 = Math.min(near.y0, d.y0)
      near.x1 = Math.max(near.x1, d.x1)
      near.y1 = Math.max(near.y1, d.y1)
    } else regions.push({ ...d })
  }
  // Merging can make areas overlap again
  for (let changed = true; changed;) {
    changed = false
    for (let i = 0; i < regions.length && !changed; i++)
      for (let j = i + 1; j < regions.length && !changed; j++) {
        const a = regions[i]
        const b = regions[j]
        if (a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0) {
          regions[i] = {
            x0: Math.min(a.x0, b.x0),
            y0: Math.min(a.y0, b.y0),
            x1: Math.max(a.x1, b.x1),
            y1: Math.max(a.y1, b.y1),
          }
          regions.splice(j, 1)
          changed = true
        }
      }
  }
  const textArea = (r: Rect) =>
    page.runs
      .filter((t) => contains(r, t.x + t.w / 2, t.y - t.size * 0.3) && !t.invisible)
      .reduce((s, t) => s + t.w * t.size, 0)
  const out = regions.filter((r) => {
    const w = r.x1 - r.x0
    const h = r.y1 - r.y0
    if (w < 24 || h < 24) return false
    // Mostly text: a decorated box around a paragraph, not a chart
    return textArea(r) < w * h * 0.25
  })
  // Pictures with a few labels printed on top are kept with their labels
  for (const im of page.images) {
    const w = im.x1 - im.x0
    const h = im.y1 - im.y0
    if (w * h > area * 0.85) continue
    const ta = textArea(im)
    if (
      ta > 0 &&
      ta < w * h * 0.2 &&
      !out.some((r) => contains(r, (im.x0 + im.x1) / 2, (im.y0 + im.y1) / 2))
    )
      out.push({ x0: im.x0, y0: im.y0, x1: im.x1, y1: im.y1 })
  }
  return out
}

function isScanned(page: PageData): boolean {
  const area = page.width * page.height
  return (
    page.runs.every((r) => r.invisible || !r.text.trim()) &&
    page.images.some((im) => (im.x1 - im.x0) * (im.y1 - im.y0) > area * 0.5)
  )
}

/** Rebuild a Word document from the pages read out of a PDF */
/**
 * A line drawn across the page just under a paragraph, like the rule under a
 * title, becomes that paragraph's bottom border so it moves with the text.
 */
function underlineParagraphs(
  page: PageData,
  grids: Grid[],
  built: { b: BuiltPara; page: number }[],
  section: Section,
  opts: LayoutOptions,
): void {
  const mine = built.filter((x) => x.page === page.index)
  if (!mine.length) return
  const textWidth = Math.max(1, page.width - section.margins.left - section.margins.right)
  for (const r of mergeRules(page.rules)) {
    if (r.dir !== 'h' || r.width > 3 || r.x1 - r.x0 < textWidth * 0.3) continue
    const y = (r.y0 + r.y1) / 2
    if (grids.some((g) => contains(g.rect, (r.x0 + r.x1) / 2, y, 2))) continue
    // Under text that sits right on it: an underline, handled with the text
    const touching = page.runs.some(
      (t) =>
        t.text.trim() &&
        t.x < r.x1 &&
        t.x + t.w > r.x0 &&
        y - t.y > -t.size * 0.5 &&
        y - t.y < t.size * 0.3,
    )
    if (touching) continue
    let best: { b: BuiltPara; gap: number } | null = null
    for (const { b } of mine) {
      if (b.para.borderBottom) continue
      const last = b.draft.lines.at(-1)!
      const gap = y - last.y
      if (gap <= 0 || gap > last.size * 2.2) continue
      if (last.x1 < r.x0 - 2 || last.x0 > r.x1 + 2) continue
      if (!best || gap < best.gap) best = { b, gap }
    }
    if (!best) continue
    const last = best.b.draft.lines.at(-1)!
    const descent = last.size * 0.22 * lineFactor(opts.font || last.font)
    const space = Math.max(0, y - last.y - descent)
    best.b.para.borderBottom = { width: r.width, color: r.color, space }
    // The border takes room, so the next paragraph needs less space above it
    const i = section.blocks.indexOf(best.b.para)
    const next = section.blocks[i + 1]
    if (i >= 0 && next?.type === 'p')
      next.spaceBefore = Math.max(0, next.spaceBefore - space - r.width)
  }
}

export function buildDocument(
  pages: PageData[],
  opts: LayoutOptions = DEFAULT_LAYOUT,
  title = '',
): DocModel {
  // ---- Prepare each page ----
  const prepared = pages.map((page) => {
    const area = page.width * page.height
    let images = opts.images ? page.images.slice() : []
    let runs = page.runs.filter((r) => r.text.length > 0)
    const ocr = runs.some((r) => r.invisible) && !runs.some((r) => !r.invisible && r.text.trim())
    if (ocr) {
      // A scan with a hidden text layer: keep the text, drop the scanned picture
      images = images.filter((im) => (im.x1 - im.x0) * (im.y1 - im.y0) < area * 0.5)
      runs = runs.map((r) => ({ ...r, invisible: false, color: '000000' }))
    } else runs = runs.filter((r) => !r.invisible)
    // Pictures behind lots of text are backgrounds, not pictures in the flow
    images = images.filter((im) => {
      const inside = runs.filter((r) => contains(im, r.x + r.w / 2, r.y - r.size * 0.3))
      const ta = inside.reduce((s, r) => s + r.w * r.size, 0)
      return !(ta > (im.x1 - im.x0) * (im.y1 - im.y0) * 0.2 && inside.length > 3)
    })
    // Text inside a picture region was drawn into the picture
    const pics = images.filter((im) => im.key.startsWith('region-'))
    runs = runs.filter(
      (r) => !pics.some((p) => contains(p, r.x + r.w / 2, r.y - r.size * 0.3, 0.5)),
    )
    images = images.filter(
      (im) =>
        im.key.startsWith('region-') ||
        !pics.some((p) => contains(p, (im.x0 + im.x1) / 2, (im.y0 + im.y1) / 2)),
    )
    const grids = opts.tables ? findTables(page.rules, page.boxes, area) : []
    const inTable = (r: TextRun) =>
      grids.find((g) => contains(g.rect, r.x + r.w / 2, r.y - r.size * 0.3, 0.5))
    const flowRuns = runs.filter((r) => !inTable(r))
    // In two columns, lines at the same height in each column are separate lines
    const gutter = findGutter(flowRuns, page.width)
    let lines: Line[]
    if (gutter) {
      const mid = (gutter.left + gutter.right) / 2
      const wide = flowRuns.filter((r) => gutter.across.has(rowKey(r)))
      // Raised or lowered marks next to a wide row belong to it
      const isWide = (r: TextRun) =>
        gutter.across.has(rowKey(r)) || wide.some((w) => Math.abs(w.y - r.y) < w.size * 0.6)
      const split = flowRuns.filter((r) => !isWide(r))
      const left = split.filter((r) => r.x + r.w / 2 <= mid)
      const right = split.filter((r) => r.x + r.w / 2 > mid)
      const across = flowRuns.filter(isWide)
      lines = [...buildLines(left), ...buildLines(right), ...buildLines(across)].sort(
        (a, b) => a.y - b.y || a.x0 - b.x0,
      )
    } else lines = buildLines(flowRuns)
    return { page, runs, flowRuns, images, grids, lines, gutter, scanned: isScanned(page) }
  })

  // ---- Header and footer ----
  const rep = opts.headersFooters
    ? findRepeated(prepared.map((p) => ({ page: p.page, lines: p.lines, images: p.images })))
    : findRepeated([])

  // ---- Margins, from where the body text sits ----
  const bodyLines = prepared.flatMap((p) =>
    p.lines.filter((l) => !rep.header.has(l) && !rep.footer.has(l)).map((l) => ({ l, p })),
  )
  const sizes = bodyLines.map(({ l }) => l.size)
  const chars = bodyLines.map(({ l }) => lineText(l).length)
  const bodySize = sizes.length ? mode(sizes, 0.5, chars) : 11
  const fontCount = new Map<string, number>()
  for (const { l } of bodyLines)
    fontCount.set(l.font, (fontCount.get(l.font) ?? 0) + lineText(l).length)
  const bodyFont = opts.font || [...fontCount].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Calibri'

  const marginsFor = (p: (typeof prepared)[number]): Margins => {
    const W = p.page.width
    const H = p.page.height
    const same = prepared.filter(
      (q) => Math.abs(q.page.width - W) < 2 && Math.abs(q.page.height - H) < 2 && !q.scanned,
    )
    const ls = same.flatMap((q) => q.lines.filter((l) => !rep.header.has(l) && !rep.footer.has(l)))
    const blocks: Rect[] = [
      ...ls,
      ...same.flatMap((q) => q.grids.map((g) => g.rect)),
      ...same.flatMap((q) =>
        q.images.filter((im) => !rep.headerImages.has(im) && !rep.footerImages.has(im)),
      ),
    ]
    if (!blocks.length) return { top: 72, bottom: 72, left: 72, right: 72, header: 36, footer: 36 }
    const x0s = blocks.map((b) => b.x0).sort((a, b) => a - b)
    const x1s = blocks.map((b) => b.x1).sort((a, b) => a - b)
    const left = Math.max(14, x0s[Math.floor(x0s.length * 0.03)])
    const right = Math.max(14, W - x1s[Math.min(x1s.length - 1, Math.ceil(x1s.length * 0.97))])
    const top = Math.max(14, Math.min(...blocks.map((b) => b.y0)) - 2)
    const bottom = Math.max(14, H - Math.max(...blocks.map((b) => b.y1)) - 14)
    const headTop = rep.headerSample
      ? Math.min(
          ...rep.headerSample.lines.map((l) => l.y0),
          ...rep.headerSample.images.map((i) => i.y0),
        )
      : top / 2
    const footBottom = rep.footerSample
      ? Math.max(
          ...rep.footerSample.lines.map((l) => l.y1),
          ...rep.footerSample.images.map((i) => i.y1),
        )
      : H - bottom / 2
    return {
      top,
      bottom,
      left,
      right: Math.min(right, W - left - 72),
      header: Math.max(8, Math.min(headTop, top - 6)),
      footer: Math.max(8, Math.min(H - footBottom, bottom - 6)),
    }
  }

  // ---- Body ----
  const sections: Section[] = []
  const built: { b: BuiltPara; page: number }[] = []
  const decorOf = (p: (typeof prepared)[number]): Decor => ({
    rules: mergeRules(p.page.rules),
    boxes: p.page.boxes,
    links: opts.links ? p.page.links : [],
  })

  let afterColumns = false
  for (const p of prepared) {
    const W = p.page.width
    const H = p.page.height
    let section = sections.at(-1)
    const margins = marginsFor(p)
    const sameSize = section && Math.abs(section.width - W) < 2 && Math.abs(section.height - H) < 2
    const gutter = p.scanned ? null : p.gutter
    const newSection = (start: Section['start'], columns?: Section['columns']): Section => {
      const s: Section = {
        width: W,
        height: H,
        margins: p.scanned
          ? { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 }
          : margins,
        blocks: [],
        start,
        columns,
        titlePage: sections.length === 0 && rep.titlePage,
      }
      sections.push(s)
      return s
    }
    if (!section || !sameSize || p.scanned || section.margins.top === 0 || afterColumns || gutter)
      section = newSection(!section || opts.pageBreaks || !sameSize ? 'page' : 'continuous')
    afterColumns = Boolean(gutter)
    const zone = { x0: section.margins.left, x1: W - section.margins.right }
    const decor = decorOf(p)
    const startCount = section.blocks.length

    if (p.scanned) {
      const im = p.page.images.reduce((a, b) =>
        (b.x1 - b.x0) * (b.y1 - b.y0) > (a.x1 - a.x0) * (a.y1 - a.y0) ? b : a,
      )
      // Slightly smaller than the page so Word doesn't push it onto a page of its own
      const scale = Math.min((W - 2) / (im.x1 - im.x0), (H - 2) / (im.y1 - im.y0), 1)
      section.blocks.push({
        ...imageParagraph(
          { ...im, x0: 0, y0: 0, x1: (im.x1 - im.x0) * scale, y1: (im.y1 - im.y0) * scale },
          { x0: 0, x1: W },
        ),
        align: 'center',
        lineMultiple: 0,
      })
    } else {
      const lines = p.lines.filter((l) => !rep.header.has(l) && !rep.footer.has(l))
      const images = p.images.filter((im) => !rep.headerImages.has(im) && !rep.footerImages.has(im))
      const ordered = orderItems(lines, images, p.grids, gutter, zone)

      let prevBottom: number | null = null
      let prevSize = bodySize
      let prevZone: Zone | null = null
      for (const it of ordered) {
        // In a two-column page, the columns and the parts across the page are separate sections
        const inColumn = it.zone !== zone
        if (gutter && prevZone && inColumn !== (prevZone !== zone)) {
          section = newSection(
            'continuous',
            inColumn ? { count: 2, space: gutter.right - gutter.left } : undefined,
          )
          prevBottom = prevBottom === null ? null : prevBottom
        } else if (gutter && !prevZone && inColumn) {
          section.columns = { count: 2, space: gutter.right - gutter.left }
        }
        // The top of the second column lines up with the top of the first
        if (prevZone && it.zone !== prevZone && inColumn && prevZone !== zone) prevBottom = null
        prevZone = it.zone
        const top = section.margins.top
        if (it.kind === 'lines') {
          const drafts = groupParagraphs(it.lines!, it.zone)
          for (const d of drafts) {
            const b = paragraphFrom(d, decor, opts)
            const first = d.lines[0]
            const f = lineFactor(opts.font || first.font)
            // Height from the top of the line to the baseline, as Word lays it out
            const ascent = first.size * (0.78 * f + ((b.para.lineMultiple || 1) - 1) * f)
            const gap = first.y - ascent - (prevBottom ?? top)
            b.para.spaceBefore = Math.max(0, Math.min(200, Math.round(gap * 2) / 2))
            if (prevBottom === null && inColumn && section.blocks.length > 0) b.para.spaceBefore = 0
            section.blocks.push(b.para)
            built.push({ b, page: p.page.index })
            const last = d.lines.at(-1)!
            prevBottom = last.y + last.size * 0.22 * lineFactor(opts.font || last.font)
            prevSize = b.size
          }
        } else if (it.kind === 'image') {
          const para = imageParagraph(it.image!, it.zone)
          para.spaceBefore = Math.max(0, Math.round(it.top - (prevBottom ?? top)))
          section.blocks.push(para)
          prevBottom = it.bottom
        } else if (it.kind === 'table') {
          const t = cellBlocks(it.grid!, p.runs, decor, opts)
          t.indent = Math.round(it.grid!.rect.x0 - it.zone.x0)
          t.spaceBefore = Math.max(
            0,
            Math.round(it.top - (prevBottom ?? top) - (prevBottom === null ? 0 : prevSize * 0.3)),
          )
          section.blocks.push(t)
          prevBottom = it.bottom
        }
      }
      underlineParagraphs(p.page, p.grids, built, section, opts)
    }
    // A new PDF page starts a new page in Word
    if (section.blocks.length > startCount && startCount > 0 && opts.pageBreaks) {
      const first = section.blocks[startCount]
      if (first.type === 'p') first.pageBreakBefore = true
      else
        section.blocks.splice(startCount, 0, {
          ...emptyParagraph(),
          pageBreakBefore: true,
          lineMultiple: 0,
        })
    }
  }

  // Without page breaks, a paragraph cut by the end of a page is joined back up
  if (!opts.pageBreaks)
    for (const s of sections)
      for (let i = s.blocks.length - 1; i > 0; i--) {
        const a = s.blocks[i - 1]
        const b = s.blocks[i]
        if (a.type !== 'p' || b.type !== 'p') continue
        const ba = built.find((x) => x.b.para === a)
        const bb = built.find((x) => x.b.para === b)
        if (!ba || !bb || ba.page === bb.page) continue
        const lastText = a.inlines.filter((x) => x.kind === 'text').at(-1)
        if (!lastText || lastText.kind !== 'text' || /[.!?:;"”)]\s*$/.test(lastText.text)) continue
        if (a.align !== b.align || Math.abs(ba.b.size - bb.b.size) > 0.5 || bb.b.para.firstLine > 2)
          continue
        a.inlines = [...a.inlines, { ...lastText, text: ' ' }, ...b.inlines]
        s.blocks.splice(i, 1)
      }

  // ---- Headings ----
  if (opts.headings) {
    const candidates = built.filter(({ b }) => {
      const text = b.para.inlines
        .map((i) => (i.kind === 'text' ? i.text : ''))
        .join('')
        .trim()
      return (
        !b.para.list &&
        b.draft.lines.length <= 3 &&
        text.length > 1 &&
        text.length <= 160 &&
        (b.size >= bodySize * 1.15 ||
          (b.size >= bodySize * 1.05 && b.draft.lines.every((l) => l.bold)))
      )
    })
    const levels = [...new Set(candidates.map(({ b }) => Math.round(b.size * 2) / 2))].sort(
      (a, b) => b - a,
    )
    for (const { b } of candidates) {
      const rank = levels.indexOf(Math.round(b.size * 2) / 2)
      b.para.heading = Math.min(3, rank + 1) as 1 | 2 | 3
    }
  }

  // ---- Lists ----
  const lists: ListDef[] = []
  if (opts.lists) {
    interface Open {
      def: ListDef
      markers: number[]
      values: number[]
      section: Section
    }
    let current: Open | null = null
    const start = (s: Section, markerX: number): Open => {
      const def: ListDef = { numId: lists.length + 1, levels: [] }
      lists.push(def)
      return { def, markers: [markerX], values: [], section: s }
    }
    for (const s of sections)
      for (const block of s.blocks) {
        if (block.type !== 'p') {
          current = null
          continue
        }
        const bp = built.find((x) => x.b.para === block)?.b
        const text = block.inlines
          .map((i) => (i.kind === 'text' ? i.text : i.kind === 'tab' ? '\t' : ''))
          .join('')
        const m = bp && !block.heading ? listMarker(text) : null
        if (!m || !bp) {
          // A paragraph lined up with the list's text continues the item above; anything else ends the list
          const lv = current?.def.levels.find((l) => Math.abs(l.left - block.indentLeft) <= 3)
          if (!lv || block.heading) current = null
          continue
        }
        const line = bp.draft.lines[0]
        const markerX = line.x0 - bp.draft.zone.x0
        // Where the text after the marker starts
        let consumed = 0
        let textX = line.x0 + 18
        for (const r of line.runs) {
          const before = consumed
          consumed += r.text.length
          if (consumed > m.length) {
            textX = before >= m.length ? r.x : r.x + (r.w * (m.length - before)) / r.text.length
            break
          }
        }
        const left = Math.max(markerX + 6, textX - bp.draft.zone.x0)
        if (current && current.section !== s) current = null
        let level = current ? current.markers.findIndex((x) => Math.abs(x - markerX) <= 3) : -1
        if (current && level < 0) {
          if (markerX < current.markers[0] - 3) current = null
          else {
            current.markers.push(markerX)
            current.markers.sort((a, b) => a - b)
            level = current.markers.indexOf(markerX)
          }
        }
        if (current && level >= 0) {
          const lv = current.def.levels[level]
          const prev = current.values[level]
          // A different kind of marker, or a count that starts again at 1, is a new list
          if (lv && (lv.kind !== m.kind || lv.prefix !== m.prefix || lv.suffix !== m.suffix))
            current = null
          else if (
            lv &&
            m.kind !== 'bullet' &&
            prev !== undefined &&
            m.value <= prev &&
            level === 0
          )
            current = null
        }
        if (!current) {
          current = start(s, markerX)
          level = 0
        }
        level = Math.min(level, 8)
        current.def.levels[level] ??= {
          kind: m.kind,
          prefix: m.prefix,
          suffix: m.suffix,
          start: m.value,
          left,
          hanging: Math.max(6, left - markerX),
        }
        current.values[level] = m.value
        current.values.length = level + 1
        block.list = { numId: current.def.numId, level }
        block.inlines = stripChars(block.inlines, m.length)
        block.indentLeft = 0
        block.firstLine = 0
        block.tabs = block.tabs?.filter((t) => t.pos > left + 2)
      }
    // Fill missing levels so Word's numbering definition is complete
    for (const d of lists)
      for (let i = 0; i < d.levels.length; i++)
        d.levels[i] ??= {
          kind: 'bullet',
          prefix: '•',
          suffix: '',
          start: 1,
          left: 18 * (i + 1),
          hanging: 18,
        }
  }

  // ---- Header and footer content ----
  const firstSection = sections[0]
  const zone0 = firstSection
    ? { x0: firstSection.margins.left, x1: firstSection.width - firstSection.margins.right }
    : { x0: 72, x1: 540 }
  const decor0 = prepared[0] ? decorOf(prepared[0]) : { rules: [], boxes: [], links: [] }
  const header = rep.headerSample
    ? headerFooterParas(rep.headerSample, zone0, pages.length, decor0, opts)
    : []
  const footer = rep.footerSample
    ? headerFooterParas(rep.footerSample, zone0, pages.length, decor0, opts)
    : []

  return { sections, header, footer, lists, bodyFont, bodySize, title }
}

export type { Block }
