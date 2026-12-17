/** PDF to images: settings, sizes and names. No DOM, so it runs in unit tests. */
import { baseName, fillPattern, pad, safeFileName } from '../../../lib/pages'

export type ImageFormat = 'jpeg' | 'png' | 'webp'

export const IMAGE_FORMATS: Record<
  ImageFormat,
  { label: string; mime: string; ext: string; lossy: boolean; alpha: boolean }
> = {
  jpeg: { label: 'JPG', mime: 'image/jpeg', ext: 'jpg', lossy: true, alpha: false },
  png: { label: 'PNG', mime: 'image/png', ext: 'png', lossy: false, alpha: true },
  webp: { label: 'WebP', mime: 'image/webp', ext: 'webp', lossy: true, alpha: true },
}

export interface ToImagesOptions {
  format: ImageFormat
  /** 1 to 100, for JPG and WebP */
  quality: number
  /** Dots per inch: 72 is screen size, 300 is print quality */
  dpi: number
  /** Empty = every page */
  pages: string
  /** dpi = use dpi; width = make every image this many pixels wide */
  sizeMode: 'dpi' | 'width'
  width: number
  /** PNG and WebP only: no white behind the page */
  transparent: boolean
  /** Form fields, comments and stamps */
  annotations: boolean
  grayscale: boolean
  /** Tokens: {name} {page} {pages} */
  namePattern: string
}

export const DEFAULT_TO_IMAGES_OPTIONS: ToImagesOptions = {
  format: 'jpeg',
  quality: 85,
  dpi: 150,
  pages: '',
  sizeMode: 'dpi',
  width: 1600,
  transparent: false,
  annotations: true,
  grayscale: false,
  namePattern: '{name}-{page}',
}

export const DPI_CHOICES = [72, 150, 300] as const

export function countToImagesAdvanced(o: ToImagesOptions): number {
  const d = DEFAULT_TO_IMAGES_OPTIONS
  return (
    (o.sizeMode === 'width' || !(DPI_CHOICES as readonly number[]).includes(o.dpi) ? 1 : 0) +
    (o.transparent && IMAGE_FORMATS[o.format].alpha ? 1 : 0) +
    (o.annotations !== d.annotations ? 1 : 0) +
    (o.grayscale ? 1 : 0) +
    (o.namePattern.trim() !== d.namePattern && o.namePattern.trim() !== '' ? 1 : 0)
  )
}

/** Browsers refuse canvases bigger than this (iPhone Safari is the strictest) */
const MAX_AREA = 16_777_216
const MAX_SIDE = 16_384

/**
 * The scale to draw a page at (1 = 72 DPI) and the image size it gives.
 * `capped` is true when the page had to be made smaller to fit in a canvas.
 */
export function pageScale(
  widthPt: number,
  heightPt: number,
  o: Pick<ToImagesOptions, 'sizeMode' | 'dpi' | 'width'>,
): { scale: number; width: number; height: number; capped: boolean } {
  let scale = o.sizeMode === 'width' ? Math.max(1, o.width) / widthPt : Math.max(1, o.dpi) / 72
  let capped = false
  const area = widthPt * heightPt * scale * scale
  if (area > MAX_AREA) {
    scale = Math.sqrt(MAX_AREA / (widthPt * heightPt))
    capped = true
  }
  const side = Math.max(widthPt, heightPt) * scale
  if (side > MAX_SIDE) {
    scale = MAX_SIDE / Math.max(widthPt, heightPt)
    capped = true
  }
  return {
    scale,
    width: Math.max(1, Math.floor(widthPt * scale)),
    height: Math.max(1, Math.floor(heightPt * scale)),
    capped,
  }
}

/** "report.pdf", page 3 of 12 -> "report-03.jpg" */
export function imageName(
  pattern: string,
  fileName: string,
  page: number,
  pageCount: number,
  format: ImageFormat,
): string {
  const stem = baseName(fileName)
  const filled = fillPattern(pattern.trim() || DEFAULT_TO_IMAGES_OPTIONS.namePattern, {
    name: stem,
    page: pad(page, pageCount),
    pages: pageCount,
  })
  return `${safeFileName(filled, `${stem}-${page}`)}.${IMAGE_FORMATS[format].ext}`
}
