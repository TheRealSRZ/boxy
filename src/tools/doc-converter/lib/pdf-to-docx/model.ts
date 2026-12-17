/**
 * What PDF to DOCX reads from each page, and the document it builds from it.
 * Coordinates are PDF points (1/72 inch) from the top-left of the page, y down.
 */

export interface FontStyle {
  /** Family name for Word, e.g. "Times New Roman" */
  family: string
  bold: boolean
  italic: boolean
  mono: boolean
  serif: boolean
}

/** One piece of text in one style, drawn left to right on one baseline */
export interface TextRun {
  text: string
  x: number
  /** Baseline */
  y: number
  w: number
  /** Font size in points */
  size: number
  font: FontStyle
  /** rrggbb */
  color: string
  /** Drawn invisibly, like the text layer over a scanned page */
  invisible?: boolean
}

/** A straight line, or a thin filled rectangle drawn as one */
export interface Rule {
  x0: number
  y0: number
  x1: number
  y1: number
  /** h = horizontal */
  dir: 'h' | 'v'
  width: number
  color: string
}

/** A filled rectangle, like a table cell's background or a highlight */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
  fill: string
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface PageImage extends Rect {
  /** PNG or JPEG bytes */
  data: Uint8Array
  mime: 'image/png' | 'image/jpeg'
  /** Same picture on several pages, e.g. a logo in the header */
  key: string
}

export interface PageLink extends Rect {
  url: string
}

export interface PageData {
  index: number
  width: number
  height: number
  runs: TextRun[]
  rules: Rule[]
  boxes: Box[]
  images: PageImage[]
  links: PageLink[]
  /** Areas drawn with curves and shapes, like charts, which can be kept as pictures */
  drawings: Rect[]
}

// ---- The Word document ----

export interface Run {
  text: string
  font: string
  /** Points */
  size: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  color: string
  /** Background colour behind the text */
  shade?: string
  vertAlign?: 'superscript' | 'subscript'
  link?: string
}

export type Inline =
  | ({ kind: 'text' } & Run)
  | { kind: 'tab' }
  | { kind: 'break' }
  | { kind: 'field'; field: 'PAGE' | 'NUMPAGES'; run: Run }
  | { kind: 'image'; image: PageImage; w: number; h: number }

export interface TabStop {
  pos: number
  align: 'left' | 'center' | 'right'
}

export interface Paragraph {
  type: 'p'
  inlines: Inline[]
  align: 'left' | 'center' | 'right' | 'both'
  /** Points */
  indentLeft: number
  indentRight: number
  /** Negative = hanging */
  firstLine: number
  spaceBefore: number
  spaceAfter: number
  /** Line height as a multiple of single spacing */
  lineMultiple: number
  heading?: 1 | 2 | 3
  list?: { numId: number; level: number }
  tabs?: TabStop[]
  pageBreakBefore?: boolean
  /** A line drawn under the paragraph, like the rule under a title */
  borderBottom?: Border & { space: number }
}

export interface Cell {
  blocks: Paragraph[]
  colSpan: number
  /** restart = first cell of cells merged down; continue = covered by the cell above */
  vMerge?: 'restart' | 'continue'
  shade?: string
  borders: { top?: Border; bottom?: Border; left?: Border; right?: Border }
  vAlign: 'top' | 'center' | 'bottom'
}

export interface Border {
  width: number
  color: string
}

export interface Table {
  type: 'table'
  /** Points */
  colWidths: number[]
  rows: { height: number; cells: Cell[] }[]
  indent: number
  spaceBefore: number
}

export type Block = Paragraph | Table

export interface Margins {
  top: number
  right: number
  bottom: number
  left: number
  header: number
  footer: number
}

export interface Section {
  width: number
  height: number
  margins: Margins
  blocks: Block[]
  /** How this section starts */
  start: 'page' | 'continuous'
  columns?: { count: number; space: number }
  /** Header and footer on this section's first page are empty */
  titlePage?: boolean
}

export type ListKind =
  'bullet' | 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman'

export interface ListLevel {
  kind: ListKind
  /** Before and after the number, e.g. "(" and ")"; for bullets, the bullet character */
  prefix: string
  suffix: string
  start: number
  /** Points */
  left: number
  hanging: number
}

export interface ListDef {
  numId: number
  levels: ListLevel[]
}

export interface DocModel {
  sections: Section[]
  header: Paragraph[]
  footer: Paragraph[]
  lists: ListDef[]
  bodyFont: string
  bodySize: number
  title: string
}

export function emptyRun(): Run {
  return {
    text: '',
    font: 'Calibri',
    size: 11,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: '000000',
  }
}

export function overlapX(a: Rect, b: Rect): number {
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
}

export function overlapY(a: Rect, b: Rect): number {
  return Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
}

export function contains(outer: Rect, x: number, y: number, pad = 0): boolean {
  return x >= outer.x0 - pad && x <= outer.x1 + pad && y >= outer.y0 - pad && y <= outer.y1 + pad
}

export function median(values: number[]): number {
  if (!values.length) return 0
  const s = values.slice().sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** The value that occurs most, after rounding to `step` */
export function mode(values: number[], step = 0.5, weights?: number[]): number {
  const counts = new Map<number, number>()
  values.forEach((v, i) => {
    const k = Math.round(v / step) * step
    counts.set(k, (counts.get(k) ?? 0) + (weights?.[i] ?? 1))
  })
  let best = 0
  let bestCount = -1
  for (const [k, c] of counts)
    if (c > bestCount) {
      best = k
      bestCount = c
    }
  return best
}
