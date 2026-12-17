/** Images to PDF: page layout and building. No DOM, so it runs in unit tests. */
import {
  clip,
  degrees,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFDocument,
  type PDFImage,
} from '@cantoo/pdf-lib'
import {
  countDocInfo,
  DEFAULT_DOC_INFO,
  MM,
  PAPER,
  type DocInfo,
  type PaperId,
} from '../../../lib/pdfDoc'

export interface ImagesOptions {
  /** image = each page is the size of its picture */
  pageSize: 'image' | PaperId | 'custom'
  orientation: 'auto' | 'portrait' | 'landscape'
  margin: 'none' | 'small' | 'large' | 'custom'
  /** Without .pdf */
  fileName: string
  /** contain = whole picture shows; cover = fills the page, edges cut off */
  fit: 'contain' | 'cover'
  /** Millimetres, for custom page size and margin */
  customWidth: number
  customHeight: number
  customMargin: number
  /** Page colour behind the picture, as #rrggbb */
  background: string
  /** Re-save every picture as JPG at this quality, no larger than maxSide */
  compress: boolean
  quality: number
  maxSide: number
  /** one PDF for all pictures, or one each */
  output: 'one' | 'each'
  info: DocInfo
}

export const DEFAULT_IMAGES_OPTIONS: ImagesOptions = {
  pageSize: 'a4',
  orientation: 'auto',
  margin: 'small',
  fileName: 'images',
  fit: 'contain',
  customWidth: 210,
  customHeight: 297,
  customMargin: 10,
  background: '#ffffff',
  compress: false,
  quality: 80,
  maxSide: 2000,
  output: 'one',
  info: DEFAULT_DOC_INFO,
}

export function countImagesAdvanced(o: ImagesOptions): number {
  const d = DEFAULT_IMAGES_OPTIONS
  return (
    (o.fit !== d.fit && o.pageSize !== 'image' ? 1 : 0) +
    (o.pageSize === 'custom' ? 1 : 0) +
    (o.margin === 'custom' ? 1 : 0) +
    (o.background.toLowerCase() !== d.background ? 1 : 0) +
    (o.compress ? 1 : 0) +
    (o.output !== d.output ? 1 : 0) +
    countDocInfo(o.info)
  )
}

const MARGIN_MM = { none: 0, small: 10, large: 20 }

/** Picture pixels to points when the page is the size of the picture (96 DPI, like a screen) */
const PX = 0.75

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface PageLayout {
  width: number
  height: number
  /** Where the picture goes, as it's shown (already turned upright) */
  image: Box
  /** Cut the picture off outside this box ("cover") */
  clip: Box | null
}

/** Where a picture of this shown size goes, in PDF points (origin bottom-left) */
export function layoutPage(imgW: number, imgH: number, o: ImagesOptions): PageLayout {
  const marginMm = o.margin === 'custom' ? Math.max(0, o.customMargin) : MARGIN_MM[o.margin]
  let m = marginMm * MM
  if (o.pageSize === 'image') {
    const w = imgW * PX
    const h = imgH * PX
    return {
      width: w + 2 * m,
      height: h + 2 * m,
      image: { x: m, y: m, width: w, height: h },
      clip: null,
    }
  }
  const paper =
    o.pageSize === 'custom'
      ? { width: Math.max(10, o.customWidth) * MM, height: Math.max(10, o.customHeight) * MM }
      : PAPER[o.pageSize]
  const short = Math.min(paper.width, paper.height)
  const long = Math.max(paper.width, paper.height)
  // Auto: wide pictures go on a landscape page
  const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && imgW > imgH)
  const width = landscape ? long : short
  const height = landscape ? short : long
  // Never let the margins eat the whole page
  m = Math.min(m, width / 2 - 1, height / 2 - 1)
  const content = { x: m, y: m, width: width - 2 * m, height: height - 2 * m }
  const scale =
    o.fit === 'cover'
      ? Math.max(content.width / imgW, content.height / imgH)
      : Math.min(content.width / imgW, content.height / imgH)
  const w = imgW * scale
  const h = imgH * scale
  return {
    width,
    height,
    image: {
      x: content.x + (content.width - w) / 2,
      y: content.y + (content.height - h) / 2,
      width: w,
      height: h,
    },
    clip: o.fit === 'cover' ? content : null,
  }
}

/** A picture ready to go in a PDF: JPG or PNG bytes, plus how to turn it upright */
export interface PreparedImage {
  bytes: Uint8Array
  type: 'jpg' | 'png'
  /** EXIF orientation still to apply: 1 (none), 3 (180°), 6 (90° clockwise) or 8 (90° anticlockwise) */
  orientation: 1 | 3 | 6 | 8
}

function hexColour(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!m) return rgb(1, 1, 1)
  return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255)
}

/** Add one page with the picture on it */
export async function addImagePage(
  doc: PDFDocument,
  img: PreparedImage,
  o: ImagesOptions,
): Promise<void> {
  const embedded: PDFImage =
    img.type === 'jpg' ? await doc.embedJpg(img.bytes) : await doc.embedPng(img.bytes)
  const sideways = img.orientation === 6 || img.orientation === 8
  const shownW = sideways ? embedded.height : embedded.width
  const shownH = sideways ? embedded.width : embedded.height
  const layout = layoutPage(shownW, shownH, o)
  const page = doc.addPage([layout.width, layout.height])
  if (o.background.toLowerCase() !== '#ffffff')
    page.drawRectangle({
      x: 0,
      y: 0,
      width: layout.width,
      height: layout.height,
      color: hexColour(o.background),
    })
  if (layout.clip) {
    const c = layout.clip
    page.pushOperators(
      pushGraphicsState(),
      rectangle(c.x, c.y, c.width, c.height),
      clip(),
      endPath(),
    )
  }
  const { x, y, width: w, height: h } = layout.image
  // pdf-lib turns a picture anticlockwise around its bottom-left corner
  if (img.orientation === 3)
    page.drawImage(embedded, { x: x + w, y: y + h, width: w, height: h, rotate: degrees(180) })
  else if (img.orientation === 6)
    page.drawImage(embedded, { x, y: y + h, width: h, height: w, rotate: degrees(-90) })
  else if (img.orientation === 8)
    page.drawImage(embedded, { x: x + w, y, width: h, height: w, rotate: degrees(90) })
  else page.drawImage(embedded, { x, y, width: w, height: h })
  if (layout.clip) page.pushOperators(popGraphicsState())
}
