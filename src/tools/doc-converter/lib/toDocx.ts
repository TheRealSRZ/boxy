/** Settings for PDF to DOCX */
import { baseName, safeFileName } from '../../../lib/pages'
import { DEFAULT_LAYOUT, type LayoutOptions } from './pdf-to-docx'

export interface ToDocxOptions extends LayoutOptions {
  /** Keep charts and diagrams drawn in the PDF as pictures */
  drawings: boolean
  /** e.g. "1-3, 5". Empty = all pages */
  pages: string
}

export const DEFAULT_TO_DOCX: ToDocxOptions = { ...DEFAULT_LAYOUT, drawings: true, pages: '' }

const ADVANCED: (keyof ToDocxOptions)[] = [
  'headersFooters',
  'tables',
  'lists',
  'headings',
  'images',
  'drawings',
  'colors',
  'links',
]

/** How many Advanced settings differ from the defaults, for the tab badge */
export function countToDocxAdvanced(o: ToDocxOptions): number {
  let n = ADVANCED.filter((k) => o[k] !== DEFAULT_TO_DOCX[k]).length
  if (o.pages.trim()) n++
  if (o.font.trim()) n++
  return n
}

/** "report.pdf" → "report.docx" */
export function docxName(fileName: string): string {
  return `${safeFileName(baseName(fileName), 'document')}.docx`
}

/** Fonts offered for "Use one font for everything", ones Word and Google Docs both have */
export const FONT_CHOICES = [
  'Arial',
  'Calibri',
  'Cambria',
  'Courier New',
  'Georgia',
  'Times New Roman',
  'Verdana',
  'Roboto',
  'Open Sans',
  'Lato',
]
