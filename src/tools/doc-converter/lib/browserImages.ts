/**
 * Browser-side picture helpers for PDF to DOCX: turn pdf.js picture data into
 * PNG or JPEG files, and draw parts of a page (charts, diagrams) as pictures.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { renderPage } from '../../../lib/pdfjs'
import type { ImageEncoder } from './pdf-to-docx/extract'
import type { Rect } from './pdf-to-docx/model'

type Encoded = { data: Uint8Array; mime: 'image/png' | 'image/jpeg' }

/** Pictures bigger than this many pixels are made smaller, to keep the .docx a sensible size */
const MAX_PIXELS = 4_000_000

async function toBytes(canvas: HTMLCanvasElement, mime: Encoded['mime']): Promise<Encoded | null> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, 0.9))
  return blob ? { data: new Uint8Array(await blob.arrayBuffer()), mime } : null
}

function hasSeeThrough(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true
  return false
}

/** Photos become JPEG; small pictures and see-through ones stay PNG */
export const encodeImage: ImageEncoder = async (img) => {
  const { width, height } = img
  const shrink = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * shrink))
  canvas.height = Math.max(1, Math.round(height * shrink))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  let source: CanvasImageSource | null = img.bitmap ?? null
  if (!source && img.data) {
    const rgba = new Uint8ClampedArray(width * height * 4)
    const d = img.data
    if (img.kind === 1) {
      const rowBytes = (width + 7) >> 3
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const v = (d[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0
          const o = (y * width + x) * 4
          rgba[o] = rgba[o + 1] = rgba[o + 2] = v
          rgba[o + 3] = 255
        }
    } else if (img.kind === 2) {
      for (let i = 0, o = 0; i + 2 < d.length && o < rgba.length; i += 3, o += 4) {
        rgba[o] = d[i]
        rgba[o + 1] = d[i + 1]
        rgba[o + 2] = d[i + 2]
        rgba[o + 3] = 255
      }
    } else rgba.set(d.subarray(0, rgba.length))
    const full = document.createElement('canvas')
    full.width = width
    full.height = height
    full.getContext('2d')?.putImageData(new ImageData(rgba, width, height), 0, 0)
    source = full
  }
  if (!source) return null
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const photo = canvas.width * canvas.height > 40_000 && !hasSeeThrough(pixels)
  return toBytes(canvas, photo ? 'image/jpeg' : 'image/png')
}

/** Draws a part of a page at 200 DPI, keeping the last page drawn for its other parts */
export function regionRenderer(pdf: PDFDocumentProxy) {
  let last: { index: number; canvas: HTMLCanvasElement; scale: number } | null = null
  return async (pageIndex: number, r: Rect): Promise<Encoded | null> => {
    if (last?.index !== pageIndex) {
      const page = await pdf.getPage(pageIndex + 1)
      const vp = page.getViewport({ scale: 1 })
      // 200 DPI, kept under about 16 million pixels for phones
      const scale = Math.min(200 / 72, Math.sqrt(16_000_000 / (vp.width * vp.height)))
      const canvas = await renderPage(page, { scale, annotations: false })
      // renderPage may draw smaller than asked for a page of extreme size
      last = { index: pageIndex, canvas, scale: canvas.width / Math.max(vp.width, 1) }
    }
    const { canvas: page, scale } = last
    const x = Math.max(0, Math.floor(r.x0 * scale))
    const y = Math.max(0, Math.floor(r.y0 * scale))
    const w = Math.min(page.width - x, Math.ceil((r.x1 - r.x0) * scale))
    const h = Math.min(page.height - y, Math.ceil((r.y1 - r.y0) * scale))
    if (w < 2 || h < 2) return null
    const out = document.createElement('canvas')
    out.width = w
    out.height = h
    out.getContext('2d')?.drawImage(page, x, y, w, h, 0, 0, w, h)
    return toBytes(out, 'image/png')
  }
}
