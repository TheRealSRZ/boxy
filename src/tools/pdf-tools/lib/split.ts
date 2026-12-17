import { PDFDocument } from '@cantoo/pdf-lib'
import {
  baseName,
  fillPattern,
  formatPages,
  pad,
  parsePages,
  safeFileName,
} from '../../../lib/pages'
import {
  applyDocInfo,
  copyDocInfo,
  DEFAULT_DOC_INFO,
  openPdf,
  type DocInfo,
} from '../../../lib/pdfDoc'
import type { Bookmark } from '../../../lib/pdfjs'

export type SplitMode = 'each' | 'every' | 'ranges' | 'pick' | 'bookmarks'

export interface SplitOptions {
  mode: SplitMode
  /** Pages per file for "every" */
  every: number
  /** One file per comma-separated part, for "ranges" */
  ranges: string
  /** The picked pages, for "pick" */
  pick: string
  /** keep = save the picked pages; remove = save everything else */
  pickAction: 'keep' | 'remove'
  /** Tokens: {name} {part} {pages} {n} */
  namePattern: string
  /** "ranges": also save the pages no range covers */
  leftovers: boolean
  /** Copy title, author and subject from the original */
  keepInfo: boolean
  info: DocInfo
}

export const DEFAULT_SPLIT_OPTIONS: SplitOptions = {
  mode: 'each',
  every: 2,
  ranges: '',
  pick: '',
  pickAction: 'keep',
  namePattern: '{name}-{part}',
  leftovers: false,
  keepInfo: true,
  info: DEFAULT_DOC_INFO,
}

export function countSplitAdvanced(o: SplitOptions): number {
  const d = DEFAULT_SPLIT_OPTIONS
  return (
    (o.namePattern.trim() !== d.namePattern && o.namePattern.trim() !== '' ? 1 : 0) +
    (o.leftovers ? 1 : 0) +
    (o.keepInfo !== d.keepInfo ? 1 : 0) +
    (o.info.password ? 1 : 0)
  )
}

/** A file the split will make */
export interface Part {
  /** 0-based page indexes */
  pages: number[]
  /** {part}: the bookmark title, or the page numbers */
  part: string
  name: string
}

export type { Bookmark } from '../../../lib/pdfjs'

export type Plan = { ok: true; parts: Part[] } | { ok: false; error: string }

/**
 * Work out which files a split makes, before anything is saved, so the list
 * can be shown as settings change.
 */
export function planSplit(
  o: SplitOptions,
  fileName: string,
  count: number,
  bookmarks: Bookmark[] = [],
): Plan {
  const groups: { pages: number[]; part?: string }[] = []
  const all = Array.from({ length: count }, (_, i) => i)

  switch (o.mode) {
    case 'each':
      for (const p of all) groups.push({ pages: [p] })
      break
    case 'every': {
      const n = Math.max(1, Math.floor(o.every) || 1)
      for (let i = 0; i < count; i += n) groups.push({ pages: all.slice(i, i + n) })
      break
    }
    case 'ranges': {
      const parsed = parsePages(o.ranges, count)
      if (!parsed.ok) return parsed
      if (parsed.groups.length === 0)
        return { ok: false, error: 'Type the page ranges to save, like 1-3, 4-6.' }
      for (const g of parsed.groups) groups.push({ pages: g.pages })
      if (o.leftovers) {
        const used = new Set(parsed.groups.flatMap((g) => g.pages))
        const rest = all.filter((p) => !used.has(p))
        if (rest.length) groups.push({ pages: rest, part: 'rest' })
      }
      break
    }
    case 'pick': {
      const parsed = parsePages(o.pick, count)
      if (!parsed.ok) return parsed
      const picked = parsed.groups.flatMap((g) => g.pages)
      if (picked.length === 0) return { ok: false, error: 'Pick at least one page.' }
      if (o.pickAction === 'keep') groups.push({ pages: picked })
      else {
        const drop = new Set(picked)
        const kept = all.filter((p) => !drop.has(p))
        if (kept.length === 0)
          return { ok: false, error: "That removes every page, so there'd be nothing to save." }
        groups.push({ pages: kept })
      }
      break
    }
    case 'bookmarks': {
      const marks = [...bookmarks]
        .filter((b) => b.page >= 0 && b.page < count)
        .sort((a, b) => a.page - b.page)
        // Two bookmarks on one page: the first one names the part
        .filter((b, i, list) => i === 0 || list[i - 1].page !== b.page)
      if (marks.length === 0) return { ok: false, error: 'This PDF has no bookmarks to split at.' }
      if (marks[0].page > 0) groups.push({ pages: all.slice(0, marks[0].page), part: 'start' })
      marks.forEach((m, i) => {
        const end = i + 1 < marks.length ? marks[i + 1].page : count
        groups.push({ pages: all.slice(m.page, end), part: m.title.trim() || `part ${i + 1}` })
      })
      break
    }
  }

  const stem = baseName(fileName)
  const pattern = o.namePattern.trim() || DEFAULT_SPLIT_OPTIONS.namePattern
  const used = new Map<string, number>()
  const parts = groups.map((g, i): Part => {
    const pages = formatPages(g.pages).replace(/\s/g, '')
    const part = g.part ?? pages
    let name = safeFileName(
      fillPattern(pattern, { name: stem, part, pages, n: pad(i + 1, groups.length) }),
      `${stem}-${i + 1}`,
    )
    // Names that clash get (2), (3)…
    const key = name.toLowerCase()
    const seen = (used.get(key) ?? 0) + 1
    used.set(key, seen)
    if (seen > 1) name = `${name} (${seen})`
    return { pages: g.pages, part, name: `${name}.pdf` }
  })
  return { ok: true, parts }
}

/** Save each part as its own PDF */
export async function splitPdf(
  bytes: Uint8Array,
  password: string | undefined,
  parts: Part[],
  o: SplitOptions,
  onProgress?: (done: number) => void,
  stopped?: () => boolean,
): Promise<{ name: string; bytes: Uint8Array; pages: number }[]> {
  const src = await openPdf(bytes, password)
  const out: { name: string; bytes: Uint8Array; pages: number }[] = []
  for (let i = 0; i < parts.length; i++) {
    if (stopped?.()) break
    const doc = await PDFDocument.create()
    const pages = await doc.copyPages(src, parts[i].pages)
    pages.forEach((p) => doc.addPage(p))
    if (o.keepInfo) copyDocInfo(src, doc)
    applyDocInfo(doc, { ...DEFAULT_DOC_INFO, password: o.info.password })
    out.push({ name: parts[i].name, bytes: await doc.save(), pages: pages.length })
    onProgress?.(i + 1)
    await new Promise((r) => setTimeout(r, 0))
  }
  return out
}
