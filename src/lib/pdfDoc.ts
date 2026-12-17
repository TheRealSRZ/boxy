/**
 * Helpers around pdf-lib (the maintained @cantoo fork, which can open
 * password-protected PDFs): opening, document details, bookmarks and page sizes.
 * No DOM, so they run in unit tests.
 */
import {
  degrees,
  EncryptedPDFError,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  type PDFPage,
} from '@cantoo/pdf-lib'
import { MAX_PAGES, TOO_MANY_PAGES } from './pages'

/** The PDF has a password, and none or the wrong one was given */
export class PdfPasswordError extends Error {
  readonly wrong: boolean
  constructor(wrong: boolean) {
    super(wrong ? "That password isn't right." : 'This PDF needs a password.')
    this.wrong = wrong
  }
}

export class PdfReadError extends Error {}

/** Open a PDF for editing. Throws PdfPasswordError or PdfReadError. */
export async function openPdf(bytes: Uint8Array, password?: string): Promise<PDFDocument> {
  const doc = await load(bytes, password)
  if (doc.getPageCount() > MAX_PAGES) throw new PdfReadError(TOO_MANY_PAGES)
  return doc
}

async function load(bytes: Uint8Array, password?: string): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (e) {
    if (!(e instanceof EncryptedPDFError)) throw unreadable(e)
  }
  // Encrypted. Many PDFs only limit editing and open with an empty password.
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false, password: password ?? '' })
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (/needs password/i.test(msg)) throw new PdfPasswordError(false)
    if (/password incorrect/i.test(msg)) throw new PdfPasswordError(Boolean(password))
    throw unreadable(e)
  }
}

function unreadable(e: unknown): PdfReadError {
  console.warn(e)
  return new PdfReadError("This file isn't a PDF, or it's damaged.")
}

/** Title, author and other details saved in the new PDF, plus an optional password */
export interface DocInfo {
  title: string
  author: string
  subject: string
  keywords: string
  /** Needed to open the new PDF. Empty = no password. */
  password: string
}

export const DEFAULT_DOC_INFO: DocInfo = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  password: '',
}

/** How many of the details are filled in, for the Advanced badge */
export function countDocInfo(info: DocInfo): number {
  return Object.values(info).filter((v) => v.trim() !== '').length
}

/** Write the details and protect the file. Call last, just before save(). */
export function applyDocInfo(doc: PDFDocument, info: DocInfo): void {
  if (info.title.trim()) doc.setTitle(info.title.trim(), { showInWindowTitleBar: true })
  if (info.author.trim()) doc.setAuthor(info.author.trim())
  if (info.subject.trim()) doc.setSubject(info.subject.trim())
  const keywords = info.keywords
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
  if (keywords.length) doc.setKeywords(keywords)
  doc.setCreator('Boxy')
  doc.setProducer('Boxy (pdf-lib)')
  const now = new Date()
  doc.setModificationDate(now)
  if (info.password) {
    // The password only guards opening: once open, printing, copying and editing are allowed
    doc.encrypt({
      userPassword: info.password,
      ownerPassword: info.password,
      permissions: {
        printing: 'highResolution',
        modifying: true,
        copying: true,
        annotating: true,
        fillingForms: true,
        contentAccessibility: true,
        documentAssembly: true,
      },
    })
  }
}

/** Copy title, author, subject and keywords from another PDF */
export function copyDocInfo(from: PDFDocument, to: PDFDocument): void {
  const title = from.getTitle()
  const author = from.getAuthor()
  const subject = from.getSubject()
  const keywords = from.getKeywords()
  if (title) to.setTitle(title)
  if (author) to.setAuthor(author)
  if (subject) to.setSubject(subject)
  if (keywords) to.setKeywords([keywords])
}

/** Bookmarks shown in a PDF viewer's sidebar. One level, in this order. */
export function addBookmarks(doc: PDFDocument, marks: { title: string; page: number }[]): void {
  if (marks.length === 0) return
  const ctx = doc.context
  const rootRef = ctx.nextRef()
  const refs = marks.map(() => ctx.nextRef())
  const pages = doc.getPages()
  marks.forEach((m, i) => {
    const page = pages[Math.min(m.page, pages.length - 1)]
    const item: Record<string, PDFObject | (PDFObject | string)[]> = {
      Title: PDFHexString.fromText(m.title),
      Parent: rootRef,
      Dest: [page.ref, 'Fit'],
    }
    if (i > 0) item.Prev = refs[i - 1]
    if (i < refs.length - 1) item.Next = refs[i + 1]
    ctx.assign(refs[i], ctx.obj(item))
  })
  ctx.assign(
    rootRef,
    ctx.obj({
      Type: 'Outlines',
      First: refs[0],
      Last: refs[refs.length - 1],
      Count: PDFNumber.of(refs.length),
    }),
  )
  doc.catalog.set(PDFName.of('Outlines'), rootRef)
  // Open the bookmarks sidebar when the file is opened
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}

/** Paper sizes in PDF points (1/72 inch), portrait */
export const PAPER = {
  a4: { label: 'A4', width: 595.28, height: 841.89 },
  letter: { label: 'Letter', width: 612, height: 792 },
  legal: { label: 'Legal', width: 612, height: 1008 },
  a3: { label: 'A3', width: 841.89, height: 1190.55 },
  a5: { label: 'A5', width: 419.53, height: 595.28 },
} as const

export type PaperId = keyof typeof PAPER

export const MM = 72 / 25.4

/** Turn a page by 90, 180 or 270 degrees clockwise, on top of its own turn */
export function rotatePage(page: PDFPage, by: number): void {
  if (by % 360 === 0) return
  page.setRotation(degrees((((page.getRotation().angle + by) % 360) + 360) % 360))
}

/** The size a viewer shows: the crop box, swapped when the page is turned sideways */
export function shownSize(page: PDFPage): { width: number; height: number } {
  const box = page.getCropBox()
  const sideways = page.getRotation().angle % 180 !== 0
  return sideways
    ? { width: box.height, height: box.width }
    : { width: box.width, height: box.height }
}

/**
 * Scale a page so it fits a sheet of the given size, centred, keeping its
 * shape. Landscape pages go on a landscape sheet. Links and form fields move
 * with the content.
 */
export function fitPage(page: PDFPage, width: number, height: number): void {
  const shown = shownSize(page)
  const landscape = shown.width > shown.height
  let W = landscape ? Math.max(width, height) : Math.min(width, height)
  let H = landscape ? Math.min(width, height) : Math.max(width, height)
  if (Math.abs(shown.width - W) < 0.5 && Math.abs(shown.height - H) < 0.5) return
  // Work in the page's own (unturned) space
  if (page.getRotation().angle % 180 !== 0) [W, H] = [H, W]
  const box = page.getCropBox()
  const f = Math.min(W / box.width, H / box.height)
  page.scaleContent(f, f)
  page.scaleAnnotations(f, f)
  // Grow the visible area around the scaled content instead of moving the content
  const x = box.x * f - (W - box.width * f) / 2
  const y = box.y * f - (H - box.height * f) / 2
  page.setMediaBox(x, y, W, H)
  page.setCropBox(x, y, W, H)
  page.setBleedBox(x, y, W, H)
  page.setTrimBox(x, y, W, H)
  page.setArtBox(x, y, W, H)
}
