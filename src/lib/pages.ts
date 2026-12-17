/** Page lists like "1-3, 5, 8-end": parsing, formatting and file names. No DOM. */

export interface PageGroup {
  /** 0-based page indexes, in the order they were written */
  pages: number[]
  /** How the group was written, tidied: "1-3", "5", "odd" */
  label: string
}

export type ParsedPages = { ok: true; groups: PageGroup[] } | { ok: false; error: string }

const END_WORDS = new Set(['end', 'last', 'z'])

function pageWord(word: string, count: number): number | string {
  const w = word.trim().toLowerCase()
  if (END_WORDS.has(w)) return count
  if (!/^\d+$/.test(w)) return `"${word.trim()}" isn't a page number.`
  const n = Number(w)
  if (n < 1) return 'Pages start at 1.'
  if (n > count)
    return `Page ${n} doesn't exist: this PDF has ${count} ${count === 1 ? 'page' : 'pages'}.`
  return n
}

function span(from: number, to: number): number[] {
  const out: number[] = []
  const step = from <= to ? 1 : -1
  for (let p = from; p !== to + step; p += step) out.push(p - 1)
  return out
}

/**
 * Read a page list. Parts are split by commas or semicolons; each part is a
 * page ("5"), a range ("2-4", "8-", "-3", "6-end"), a backwards range ("5-1")
 * or a word ("all", "odd", "even"). Each part becomes one group, so a split by
 * ranges can make one file per part. Empty text gives no groups.
 */
export function parsePages(text: string, count: number): ParsedPages {
  const groups: PageGroup[] = []
  const parts = text
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean)
  for (const part of parts) {
    const word = part.toLowerCase()
    if (word === 'all') {
      groups.push({ pages: span(1, count), label: count > 1 ? `1-${count}` : '1' })
      continue
    }
    if (word === 'odd' || word === 'even') {
      const pages = span(1, count).filter((i) => (word === 'odd' ? i % 2 === 0 : i % 2 === 1))
      if (pages.length === 0) return { ok: false, error: 'This PDF has no even pages.' }
      groups.push({ pages, label: word })
      continue
    }
    const range = /^([^-–—]*)\s*[-–—]\s*([^-–—]*)$/.exec(part)
    if (range) {
      const from = range[1].trim() === '' ? 1 : pageWord(range[1], count)
      const to = range[2].trim() === '' ? count : pageWord(range[2], count)
      if (typeof from === 'string') return { ok: false, error: from }
      if (typeof to === 'string') return { ok: false, error: to }
      groups.push({ pages: span(from, to), label: from === to ? `${from}` : `${from}-${to}` })
      continue
    }
    const n = pageWord(part, count)
    if (typeof n === 'string') return { ok: false, error: n }
    groups.push({ pages: [n - 1], label: `${n}` })
  }
  return { ok: true, groups }
}

/** Every page of the groups, in order. Empty text means every page. */
export function pagesOrAll(text: string, count: number): number[] | string {
  const parsed = parsePages(text, count)
  if (!parsed.ok) return parsed.error
  return parsed.groups.length === 0 ? span(1, count) : parsed.groups.flatMap((g) => g.pages)
}

/** [0, 1, 2, 4, 7, 8] -> "1-3, 5, 8-9". Keeps the given order; runs must go up by one. */
export function formatPages(pages: number[]): string {
  const out: string[] = []
  let i = 0
  while (i < pages.length) {
    let j = i
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++
    out.push(j === i ? `${pages[i] + 1}` : `${pages[i] + 1}-${pages[j] + 1}`)
    i = j + 1
  }
  return out.join(', ')
}

/** Characters Windows, macOS or Linux refuse in file names */
export function safeFileName(name: string, fallback = 'file'): string {
  const clean = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 180)
  return clean || fallback
}

/** "report.final.pdf" -> "report.final" */
export function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot > 0 ? fileName.slice(0, dot) : fileName
}

/** Fill {tokens} in a name pattern. Unknown tokens are left as typed. */
export function fillPattern(pattern: string, values: Record<string, string | number>): string {
  return pattern.replace(/\{(\w+)\}/g, (all, key: string) =>
    key in values ? String(values[key]) : all,
  )
}

/** 7 of 120 -> "007", so files sort in page order */
export function pad(n: number, total: number): string {
  return String(n).padStart(String(total).length, '0')
}

/**
 * The most pages a PDF may have here. A 1 KB PDF can claim millions of pages
 * (one page listed over and over), which would freeze the tab building lists.
 */
export const MAX_PAGES = 10_000
export const TOO_MANY_PAGES = `This PDF has more than ${MAX_PAGES.toLocaleString('en')} pages, too many to open here.`
