/**
 * Finds tables drawn with lines: groups of horizontal and vertical lines that
 * cross each other form a grid, and gaps in the lines mark merged cells.
 */
import type { Border, Box, Rect, Rule } from './model'

export interface GridCell {
  r0: number
  r1: number
  c0: number
  c1: number
  rect: Rect
  shade?: string
  borders: { top?: Border; bottom?: Border; left?: Border; right?: Border }
}

export interface Grid {
  rect: Rect
  xs: number[]
  ys: number[]
  cells: GridCell[]
}

const TOL = 2

/** Join pieces of the same line, like a row border drawn cell by cell */
export function mergeRules(rules: Rule[]): Rule[] {
  const out: Rule[] = []
  for (const dir of ['h', 'v'] as const) {
    const list = rules
      .filter((r) => r.dir === dir)
      .map((r) => ({ ...r }))
      .sort((a, b) => (dir === 'h' ? a.y0 - b.y0 || a.x0 - b.x0 : a.x0 - b.x0 || a.y0 - b.y0))
    const merged: Rule[] = []
    for (const r of list) {
      const last = merged.find((m) =>
        dir === 'h'
          ? Math.abs(m.y0 - r.y0) < 1 && r.x0 <= m.x1 + TOL && r.x1 >= m.x0 - TOL
          : Math.abs(m.x0 - r.x0) < 1 && r.y0 <= m.y1 + TOL && r.y1 >= m.y0 - TOL,
      )
      if (last) {
        if (dir === 'h') {
          last.x0 = Math.min(last.x0, r.x0)
          last.x1 = Math.max(last.x1, r.x1)
        } else {
          last.y0 = Math.min(last.y0, r.y0)
          last.y1 = Math.max(last.y1, r.y1)
        }
        last.width = Math.max(last.width, r.width)
      } else merged.push(r)
    }
    out.push(...merged)
  }
  return out
}

function crosses(h: Rule, v: Rule): boolean {
  return v.x0 >= h.x0 - TOL && v.x0 <= h.x1 + TOL && h.y0 >= v.y0 - TOL && h.y0 <= v.y1 + TOL
}

function cluster(values: number[], tol = TOL): number[] {
  const s = values.slice().sort((a, b) => a - b)
  const out: number[][] = []
  for (const v of s) {
    const last = out[out.length - 1]
    if (last && v - last[last.length - 1] <= tol) last.push(v)
    else out.push([v])
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length)
}

/** Share of the span [a, b] that lines along `pos` cover */
function coverage(lines: Rule[], dir: 'h' | 'v', pos: number, a: number, b: number): Rule | null {
  const len = b - a
  if (len <= 0) return null
  let covered = 0
  let best: Rule | null = null
  for (const l of lines) {
    if (dir === 'h' ? Math.abs(l.y0 - pos) > TOL : Math.abs(l.x0 - pos) > TOL) continue
    const lo = dir === 'h' ? l.x0 : l.y0
    const hi = dir === 'h' ? l.x1 : l.y1
    const ov = Math.min(hi, b) - Math.max(lo, a)
    if (ov > 0) {
      covered += ov
      best = l
    }
  }
  return covered >= len * 0.6 ? best : null
}

function border(r: Rule | null): Border | undefined {
  return r ? { width: r.width, color: r.color } : undefined
}

/**
 * Tables on a page. `pageArea` stops a frame drawn around the whole page from
 * being read as a one-cell table.
 */
export function findTables(rules: Rule[], boxes: Box[], pageArea: number): Grid[] {
  const lines = mergeRules(rules).filter((r) => (r.dir === 'h' ? r.x1 - r.x0 > 4 : r.y1 - r.y0 > 4))
  const hs = lines.filter((l) => l.dir === 'h')
  const vs = lines.filter((l) => l.dir === 'v')

  // Group lines that touch into separate tables
  const parent = lines.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const idx = new Map(lines.map((l, i) => [l, i]))
  for (const h of hs)
    for (const v of vs) if (crosses(h, v)) parent[find(idx.get(h)!)] = find(idx.get(v)!)
  const groups = new Map<number, Rule[]>()
  lines.forEach((l, i) => {
    const root = find(i)
    groups.set(root, [...(groups.get(root) ?? []), l])
  })

  const grids: Grid[] = []
  for (const group of groups.values()) {
    const gh = group.filter((l) => l.dir === 'h')
    const gv = group.filter((l) => l.dir === 'v')
    if (gh.length < 2 || gv.length < 2) continue
    const xs = cluster(gv.map((v) => v.x0))
    const ys = cluster(gh.map((h) => h.y0))
    if (xs.length < 2 || ys.length < 2) continue
    const rect = { x0: xs[0], y0: ys[0], x1: xs[xs.length - 1], y1: ys[ys.length - 1] }
    const w = rect.x1 - rect.x0
    const h = rect.y1 - rect.y0
    if (w < 20 || h < 8) continue
    const rows = ys.length - 1
    const cols = xs.length - 1
    if (rows * cols === 1 && w * h > pageArea * 0.6) continue

    // Join grid squares that have no line between them
    const id = (r: number, c: number) => r * cols + c
    const up = Array.from({ length: rows * cols }, (_, i) => i)
    const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])))
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols && !coverage(gv, 'v', xs[c + 1], ys[r], ys[r + 1]))
          up[root(id(r, c + 1))] = root(id(r, c))
        if (r + 1 < rows && !coverage(gh, 'h', ys[r + 1], xs[c], xs[c + 1]))
          up[root(id(r + 1, c))] = root(id(r, c))
      }
    const spans = new Map<number, { r0: number; r1: number; c0: number; c1: number }>()
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const k = root(id(r, c))
        const s = spans.get(k)
        if (!s) spans.set(k, { r0: r, r1: r, c0: c, c1: c })
        else {
          s.r0 = Math.min(s.r0, r)
          s.r1 = Math.max(s.r1, r)
          s.c0 = Math.min(s.c0, c)
          s.c1 = Math.max(s.c1, c)
        }
      }
    // A merged area that isn't a rectangle can't be one Word cell: split it back into squares
    let square = true
    for (const [k, s] of spans) {
      for (let r = s.r0; r <= s.r1; r++)
        for (let c = s.c0; c <= s.c1; c++) if (root(id(r, c)) !== k) square = false
    }
    const cells: GridCell[] = []
    const make = (r0: number, r1: number, c0: number, c1: number) => {
      const cr = { x0: xs[c0], x1: xs[c1 + 1], y0: ys[r0], y1: ys[r1 + 1] }
      const fill = boxes.find(
        (b) =>
          b.x0 <= cr.x0 + 3 &&
          b.x1 >= cr.x1 - 3 &&
          b.y0 <= cr.y0 + 3 &&
          b.y1 >= cr.y1 - 3 &&
          (b.x1 - b.x0) * (b.y1 - b.y0) < (cr.x1 - cr.x0) * (cr.y1 - cr.y0) * 4,
      )
      cells.push({
        r0,
        r1,
        c0,
        c1,
        rect: cr,
        shade: fill?.fill,
        borders: {
          top: border(coverage(gh, 'h', ys[r0], cr.x0, cr.x1)),
          bottom: border(coverage(gh, 'h', ys[r1 + 1], cr.x0, cr.x1)),
          left: border(coverage(gv, 'v', xs[c0], cr.y0, cr.y1)),
          right: border(coverage(gv, 'v', xs[c1 + 1], cr.y0, cr.y1)),
        },
      })
    }
    if (square) for (const s of spans.values()) make(s.r0, s.r1, s.c0, s.c1)
    else for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) make(r, r, c, c)
    cells.sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0)
    grids.push({ rect, xs, ys, cells })
  }
  return grids
}
