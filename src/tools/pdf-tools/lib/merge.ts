import { PDFDocument } from '@cantoo/pdf-lib'
import { pagesOrAll } from '../../../lib/pages'
import {
  addBookmarks,
  applyDocInfo,
  countDocInfo,
  DEFAULT_DOC_INFO,
  fitPage,
  openPdf,
  PAPER,
  rotatePage,
  shownSize,
  type DocInfo,
  type PaperId,
} from '../../../lib/pdfDoc'

export type Rotation = 0 | 90 | 180 | 270

export interface MergeOptions {
  /** Without .pdf */
  fileName: string
  /** keep = every page keeps its size; first = match the first page */
  pageSize: 'keep' | 'first' | PaperId
  /** odd = each file starts on a right-hand page when printed double-sided */
  blankPages: 'none' | 'odd' | 'between'
  /** A bookmark at the start of each file, named after it */
  bookmarks: boolean
  info: DocInfo
}

export const DEFAULT_MERGE_OPTIONS: MergeOptions = {
  fileName: 'merged',
  pageSize: 'keep',
  blankPages: 'none',
  bookmarks: false,
  info: DEFAULT_DOC_INFO,
}

/** Per-file choices, kept with the file rather than in presets */
export interface MergeSource {
  name: string
  bytes: Uint8Array
  password?: string
  /** Empty = every page */
  pages: string
  rotate: Rotation
}

export function countMergeAdvanced(o: MergeOptions, sources: { pages: string; rotate: number }[]) {
  return (
    (o.pageSize !== 'keep' ? 1 : 0) +
    (o.blankPages !== 'none' ? 1 : 0) +
    (o.bookmarks ? 1 : 0) +
    countDocInfo(o.info) +
    sources.filter((s) => s.pages.trim() !== '' || s.rotate !== 0).length
  )
}

export class MergeError extends Error {
  readonly file: string
  constructor(file: string, message: string) {
    super(message)
    this.file = file
  }
}

/** Join the PDFs in order. Throws MergeError naming the file that failed. */
export async function mergePdfs(
  sources: MergeSource[],
  o: MergeOptions,
  onProgress?: (done: number) => void,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const out = await PDFDocument.create()
  const marks: { title: string; page: number }[] = []
  let sheet: { width: number; height: number } | null =
    o.pageSize === 'keep' || o.pageSize === 'first' ? null : PAPER[o.pageSize]

  for (let i = 0; i < sources.length; i++) {
    const s = sources[i]
    let src: PDFDocument
    try {
      src = await openPdf(s.bytes, s.password)
    } catch (e) {
      throw new MergeError(s.name, e instanceof Error ? e.message : "It couldn't be opened.")
    }
    const indexes = pagesOrAll(s.pages, src.getPageCount())
    if (typeof indexes === 'string') throw new MergeError(s.name, indexes)
    const start = out.getPageCount()
    const copied = await out.copyPages(src, indexes)
    for (const page of copied) {
      rotatePage(page, s.rotate)
      if (o.pageSize === 'first' && !sheet) sheet = shownSize(page)
      if (sheet) fitPage(page, sheet.width, sheet.height)
      out.addPage(page)
    }
    if (o.bookmarks && copied.length > 0)
      marks.push({ title: s.name.replace(/\.pdf$/i, ''), page: start })
    const last = i === sources.length - 1
    const count = out.getPageCount()
    if (!last && count > 0 && (o.blankPages === 'between' || (o.blankPages === 'odd' && count % 2)))
      addBlankLike(out)
    onProgress?.(i + 1)
    // Let the page repaint between files
    await new Promise((r) => setTimeout(r, 0))
  }

  if (out.getPageCount() === 0) throw new MergeError('', 'No pages were picked from any file.')
  addBookmarks(out, marks)
  applyDocInfo(out, o.info)
  const bytes = await out.save()
  return { bytes, pageCount: out.getPageCount() }
}

/** An empty page the size the last page is shown at */
function addBlankLike(doc: PDFDocument): void {
  const pages = doc.getPages()
  const { width, height } = shownSize(pages[pages.length - 1])
  doc.addPage([width, height])
}
