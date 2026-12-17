/**
 * pdf.js, loaded only when a PDF is opened. It reads PDFs in a worker and draws
 * pages onto canvases, for thumbnails and PDF to images.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { MAX_PAGES, TOO_MANY_PAGES } from './pages'

type PdfJs = typeof import('pdfjs-dist')

/** A top-level bookmark and the page (from 0) it opens */
export interface Bookmark {
  title: string
  page: number
}

let lib: Promise<PdfJs> | null = null
/** One worker reads every PDF, rather than one each */
let sharedWorker: InstanceType<PdfJs['PDFWorker']> | null = null

export function loadPdfJs(): Promise<PdfJs> {
  lib ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    sharedWorker ??= new pdfjs.PDFWorker()
    return pdfjs
  })
  // Let a failed download be tried again
  lib.catch(() => (lib = null))
  return lib
}

/** Files pdf.js fetches only when a PDF needs them, copied to dist/pdfjs/ by vite.config.ts */
const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`

export class PdfLockedError extends Error {
  readonly wrong: boolean
  constructor(wrong: boolean) {
    super(wrong ? "That password isn't right." : 'This PDF needs a password.')
    this.wrong = wrong
  }
}

interface Entry {
  password: string | undefined
  doc: Promise<PDFDocumentProxy>
  /** Frees the document's memory in the worker */
  close: () => void
}

/** Opened PDFs by file; a file can be open with more than one password while one is tried */
const docs = new Map<File, Entry[]>()

/**
 * The opened PDF for a file, shared by every thumbnail of it. Throws
 * PdfLockedError when it needs a password, or an Error when it can't be read.
 */
export function openDoc(file: File, password?: string): Promise<PDFDocumentProxy> {
  const cached = docs.get(file)?.find((e) => e.password === password)
  if (cached) return cached.doc
  let task: ReturnType<PdfJs['getDocument']> | null = null
  let closed = false
  const doc = (async () => {
    const pdfjs = await loadPdfJs()
    const data = new Uint8Array(await file.arrayBuffer())
    if (closed) throw new Error('Closed')
    task = pdfjs.getDocument({
      data,
      password,
      worker: sharedWorker ?? undefined,
      cMapUrl: `${ASSETS}cmaps/`,
      standardFontDataUrl: `${ASSETS}standard_fonts/`,
      wasmUrl: `${ASSETS}wasm/`,
      iccUrl: `${ASSETS}iccs/`,
      enableXfa: false,
    })
    let opened: PDFDocumentProxy
    try {
      opened = await task.promise
    } catch (e) {
      if (e instanceof pdfjs.PasswordException || (e as Error)?.name === 'PasswordException')
        throw new PdfLockedError(
          (e as { code?: number }).code === pdfjs.PasswordResponses.INCORRECT_PASSWORD,
        )
      throw new Error("This file isn't a PDF, or it's damaged.", { cause: e })
    }
    if (opened.numPages > MAX_PAGES) throw new Error(TOO_MANY_PAGES)
    return opened
  })()
  const close = () => {
    closed = true
    void task?.destroy().catch(() => {})
  }
  const entry = { password, doc, close }
  docs.set(file, [...(docs.get(file) ?? []), entry])
  // A failed open is not kept, so it can be tried again
  doc.catch(() => {
    const left = (docs.get(file) ?? []).filter((e) => e !== entry)
    if (left.length) docs.set(file, left)
    else docs.delete(file)
  })
  return doc
}

/**
 * Open a PDF to read its text, fonts and drawings once, not shared with
 * thumbnails. Font names are kept (fontExtraProperties). Call close() after.
 */
export async function openForReading(
  file: File,
  password?: string,
): Promise<{ doc: PDFDocumentProxy; close: () => void }> {
  const pdfjs = await loadPdfJs()
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    password,
    worker: sharedWorker ?? undefined,
    cMapUrl: `${ASSETS}cmaps/`,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
    enableXfa: false,
    fontExtraProperties: true,
  })
  const close = () => void task.destroy().catch(() => {})
  let doc: PDFDocumentProxy
  try {
    doc = await task.promise
  } catch (e) {
    close()
    if (e instanceof pdfjs.PasswordException || (e as Error)?.name === 'PasswordException')
      throw new PdfLockedError(
        (e as { code?: number }).code === pdfjs.PasswordResponses.INCORRECT_PASSWORD,
      )
    throw new Error("This file isn't a PDF, or it's damaged.", { cause: e })
  }
  if (doc.numPages > MAX_PAGES) {
    close()
    throw new Error(TOO_MANY_PAGES)
  }
  return { doc, close }
}

/** Free the memory pdf.js holds for a file once it's removed from the list */
export function closeDoc(file: File): void {
  docs.get(file)?.forEach((e) => e.close())
  docs.delete(file)
}

/** Top-level bookmarks and the page each opens */
export async function readBookmarks(doc: PDFDocumentProxy): Promise<Bookmark[]> {
  const outline = (await doc.getOutline()) ?? []
  const marks: Bookmark[] = []
  for (const item of outline) {
    try {
      const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
      const target = dest?.[0]
      if (target == null) continue
      const page =
        typeof target === 'number'
          ? target
          : await doc.getPageIndex(target as { num: number; gen: number })
      marks.push({ title: item.title, page })
    } catch {
      // A bookmark pointing nowhere is skipped
    }
  }
  return marks
}

// Draw a few pages at a time so thumbnails don't freeze the page
const MAX_RUNNING = 2
let running = 0
const waiting: (() => void)[] = []

export async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) await new Promise<void>((r) => waiting.push(r))
  running++
  try {
    return await job()
  } finally {
    running--
    waiting.shift()?.()
  }
}

const MAX_CANVAS_SIDE = 16_384
const MAX_CANVAS_AREA = 16_777_216

export interface RenderOptions {
  /** 1 = 72 DPI */
  scale: number
  transparent?: boolean
  /** Draw form fields, comments and stamps */
  annotations?: boolean
  signal?: AbortSignal
}

/** Draw a page onto a new canvas */
export async function renderPage(
  page: PDFPageProxy,
  { scale, transparent = false, annotations = true, signal }: RenderOptions,
): Promise<HTMLCanvasElement> {
  const pdfjs = await loadPdfJs()
  // Keep the canvas within what browsers allow (16 megapixels, 16384 px a side):
  // a page can claim to be 1 × 10,000,000 points
  const base = page.getViewport({ scale: 1 })
  const fit = Math.min(
    scale,
    MAX_CANVAS_SIDE / Math.max(base.width, 1),
    MAX_CANVAS_SIDE / Math.max(base.height, 1),
    Math.sqrt(MAX_CANVAS_AREA / Math.max(base.width * base.height, 1)),
  )
  const viewport = page.getViewport({ scale: fit })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  // pdf.js makes an opaque context when given only the canvas, so hand it one that can be see-through
  const context = canvas.getContext('2d', { alpha: transparent })
  if (!context) throw new Error('Your browser ran out of memory for this page.')
  const task = page.render({
    canvas: null,
    canvasContext: context,
    viewport,
    background: transparent ? 'rgba(0,0,0,0)' : '#ffffff',
    annotationMode: annotations
      ? pdfjs.AnnotationMode.ENABLE_STORAGE
      : pdfjs.AnnotationMode.DISABLE,
  })
  const abort = () => task.cancel()
  signal?.addEventListener('abort', abort)
  try {
    await task.promise
  } finally {
    signal?.removeEventListener('abort', abort)
  }
  return canvas
}
