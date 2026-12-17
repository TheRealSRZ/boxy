/**
 * PDF to DOCX: read each page, keep drawings as pictures, rebuild the
 * document's structure, and write the .docx.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { extractPage, type ImageEncoder, type OpsTable } from './extract'
import { buildDocument, pictureRegions, type LayoutOptions } from './layout'
import type { PageData, Rect } from './model'
import { writeDocx } from './writeDocx'

export { DEFAULT_LAYOUT, type LayoutOptions } from './layout'

export interface PdfToDocxSetup {
  OPS: OpsTable
  encode?: ImageEncoder
  /** Draws part of a page as a picture, for charts and diagrams */
  renderRegion?: (
    pageIndex: number,
    rect: Rect,
  ) => Promise<{ data: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null>
}

export interface PdfToDocxReport {
  pages: number
  /** Pages with no text, like scans, which were kept as pictures */
  scannedPages: number[]
  tables: number
  pictures: number
}

export async function pdfToDocx(
  pdf: PDFDocumentProxy,
  pageNumbers: number[],
  options: LayoutOptions & { drawings: boolean },
  setup: PdfToDocxSetup,
  onPage?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; report: PdfToDocxReport }> {
  const pages: PageData[] = []
  let n = 0
  for (const num of pageNumbers) {
    signal?.throwIfAborted()
    const page = await pdf.getPage(num)
    // Pictures are read even when left out, so scanned pages are still kept
    const data = await extractPage(page, num - 1, setup.OPS, setup.encode)
    if (options.images && options.drawings && setup.renderRegion) {
      for (const [i, rect] of pictureRegions(data).entries()) {
        const pic = await setup.renderRegion(num - 1, rect)
        if (pic) data.images.push({ ...rect, ...pic, key: `region-${num}-${i}` })
      }
    }
    page.cleanup()
    pages.push(data)
    onPage?.(++n, pageNumbers.length)
  }
  let title = ''
  try {
    const meta = await pdf.getMetadata()
    const info = meta.info as { Title?: string }
    title = typeof info?.Title === 'string' ? info.Title : ''
  } catch {
    // No title
  }
  const model = buildDocument(pages, options, title)
  const scannedPages = pages
    .filter((p) => p.runs.every((r) => r.invisible || !r.text.trim()))
    .map((p) => p.index + 1)
  let tables = 0
  for (const s of model.sections) tables += s.blocks.filter((b) => b.type === 'table').length
  const bytes = await writeDocx(model)
  return {
    bytes,
    report: {
      pages: pages.length,
      scannedPages,
      tables,
      pictures: options.images
        ? pages.reduce((s, p) => s + p.images.length, 0)
        : scannedPages.length,
    },
  }
}
