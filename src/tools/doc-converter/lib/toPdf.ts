import { safeFileName } from '../../../lib/pages'
/** Settings for DOCX to PDF, and the LibreOffice export settings they become */

export type ImageQuality = 'lossless' | 'high' | 'balanced' | 'small'
export type Archive = 'none' | 'pdfa1' | 'pdfa2' | 'pdfa3'
export type Comments = 'none' | 'notes'

export interface ToPdfOptions {
  /** Get missing fonts from this computer (Chrome and Edge) */
  computerFonts: boolean
  /** Download missing free fonts (Google Fonts) */
  freeFonts: boolean
  imageQuality: ImageQuality
  /** e.g. "1-3, 5". Empty = all pages */
  pages: string
  bookmarks: boolean
  /** Tagged PDF, for screen readers */
  accessible: boolean
  archive: Archive
  comments: Comments
  /** Keep text boxes and check boxes fillable */
  formFields: boolean
  watermark: string
  /** Needed to open the PDF. Not saved in presets. */
  password: string
}

export const DEFAULT_TO_PDF: ToPdfOptions = {
  computerFonts: false,
  freeFonts: true,
  imageQuality: 'high',
  pages: '',
  bookmarks: true,
  accessible: true,
  archive: 'none',
  comments: 'none',
  formFields: true,
  watermark: '',
  password: '',
}

/** How many Advanced settings differ from the defaults, for the tab badge */
export function countToPdfAdvanced(o: ToPdfOptions): number {
  let n = 0
  if (o.pages.trim()) n++
  if (o.bookmarks !== DEFAULT_TO_PDF.bookmarks) n++
  if (o.accessible !== DEFAULT_TO_PDF.accessible) n++
  if (o.archive !== 'none') n++
  if (o.comments !== 'none') n++
  if (o.formFields !== DEFAULT_TO_PDF.formFields) n++
  if (o.watermark.trim()) n++
  if (o.password) n++
  return n
}

/** "1-3, 5,8-" → "1-3;5;8-", or an error message */
export function pageRange(text: string): string | { error: string } {
  const t = text.trim()
  if (!t) return ''
  const parts = t
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean)
  const out: string[] = []
  for (const p of parts) {
    const m = p.match(/^(\d+)?\s*(?:(-|–|to)\s*(\d+|end)?)?$/i)
    if (!m || (!m[1] && !m[3]))
      return { error: `"${p}" isn't a page or range. Use numbers like 1-3, 5.` }
    const a = m[1] ? Number(m[1]) : 1
    const b = m[3] && !/end/i.test(m[3]) ? Number(m[3]) : null
    if (a < 1 || (b !== null && b < a))
      return { error: `"${p}" goes backwards or starts before page 1.` }
    out.push(m[2] ? `${a}-${b ?? ''}` : `${a}`)
  }
  return out.join(';')
}

type Value = { type: 'boolean' | 'long' | 'string'; value: string }

/** LibreOffice's PDF export settings (its FilterData), as JSON */
export function filterData(o: ToPdfOptions): string | { error: string } {
  const range = pageRange(o.pages)
  if (typeof range !== 'string') return range
  const d: Record<string, Value> = {}
  const bool = (v: boolean): Value => ({ type: 'boolean', value: String(v) })
  const long = (v: number): Value => ({ type: 'long', value: String(v) })
  if (range) d.PageRange = { type: 'string', value: range }
  switch (o.imageQuality) {
    case 'lossless':
      d.UseLosslessCompression = bool(true)
      d.ReduceImageResolution = bool(false)
      break
    case 'high':
      d.Quality = long(90)
      d.ReduceImageResolution = bool(false)
      break
    case 'balanced':
      d.Quality = long(80)
      d.ReduceImageResolution = bool(true)
      d.MaxImageResolution = long(300)
      break
    case 'small':
      d.Quality = long(60)
      d.ReduceImageResolution = bool(true)
      d.MaxImageResolution = long(150)
      break
  }
  d.ExportBookmarks = bool(o.bookmarks)
  d.UseTaggedPDF = bool(o.accessible || o.archive !== 'none')
  if (o.archive !== 'none') d.SelectPdfVersion = long({ pdfa1: 1, pdfa2: 2, pdfa3: 3 }[o.archive])
  d.ExportNotes = bool(o.comments === 'notes')
  // PDF/A doesn't allow form fields
  d.ExportFormFields = bool(o.formFields && o.archive === 'none')
  if (o.watermark.trim()) d.Watermark = { type: 'string', value: o.watermark.trim() }
  return JSON.stringify(d)
}

/** "Report (final).docx" → "Report (final).pdf" */
export function pdfName(fileName: string): string {
  const base = fileName.replace(
    /\.(docx|docm|dotx|dotm|doc|dot|odt|ott|rtf|txt|wpd|wps|pages)$/i,
    '',
  )
  return `${safeFileName(base, 'document')}.pdf`
}
