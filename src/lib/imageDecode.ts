/** Open any image the browser or Boxy's bundled decoders can read. Shared by several tools. */
import { inputKind, jpegWithoutOrientation, type InputKind } from './imageFile'

/** A decoded picture, ready to draw on a canvas */
export interface Decoded {
  source: CanvasImageSource
  width: number
  height: number
  kind: InputKind
  /** Vector input (SVG): it can be drawn at any size without blur */
  vector: boolean
  close: () => void
}

export class DecodeError extends Error {}

function fromBitmap(bitmap: ImageBitmap, kind: InputKind): Decoded {
  return {
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    kind,
    vector: false,
    close: () => bitmap.close(),
  }
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new DecodeError('The browser could not open this image.'))
    img.src = url
  })
}

/**
 * SVGs need a size to be drawn. Use width/height when they're plain numbers,
 * otherwise the viewBox, otherwise 512 px wide.
 */
export function svgSize(text: string): { width: number; height: number } {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? ''
  const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1]
  const px = (v?: string) => {
    if (!v || !/^\s*[\d.]+\s*(px)?\s*$/i.test(v)) return undefined
    const n = parseFloat(v)
    return n > 0 ? n : undefined
  }
  const box = attr('viewBox')
    ?.split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n))
  const ratio = box && box.length === 4 && box[2] > 0 && box[3] > 0 ? box[2] / box[3] : undefined
  let w = px(attr('width'))
  let h = px(attr('height'))
  if (w && !h) h = ratio ? w / ratio : w
  if (h && !w) w = ratio ? h * ratio : h
  if (!w || !h) {
    if (box && ratio) {
      w = box[2]
      h = box[3]
    } else {
      w = 512
      h = 512
    }
  }
  return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }
}

async function decodeSvg(file: File): Promise<Decoded> {
  const text = await file.text()
  const { width, height } = svgSize(text)
  // Give the SVG an explicit size so every browser draws it the same way
  const sized = text.replace(/<svg\b([^>]*)>/i, (_, attrs: string) => {
    const rest = attrs.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '')
    return `<svg width="${width}" height="${height}"${rest}>`
  })
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }))
  try {
    const img = await loadImg(url)
    return { source: img, width, height, kind: 'svg', vector: true, close: () => {} }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function decodeHeic(file: File): Promise<Decoded> {
  const { heicTo } = await import('heic-to/csp')
  try {
    return fromBitmap(await heicTo({ blob: file, type: 'bitmap' }), 'heic')
  } catch {
    throw new DecodeError("This HEIC file couldn't be read. It may be damaged.")
  }
}

async function decodeTiff(file: File): Promise<Decoded> {
  const UTIF = (await import('utif2')).default
  const buf = await file.arrayBuffer()
  let ifds
  try {
    ifds = UTIF.decode(buf)
  } catch {
    throw new DecodeError("This TIFF file couldn't be read.")
  }
  // A TIFF can hold several pages and thumbnails: take the biggest picture
  const pages = ifds.filter((f) => f['t256'] && f['t257'])
  if (pages.length === 0) throw new DecodeError('This TIFF file has no picture in it.')
  const page = pages.reduce((a, b) => {
    const area = (f: typeof a) => Number(f['t256']) * Number(f['t257'])
    return area(b) > area(a) ? b : a
  })
  UTIF.decodeImage(buf, page)
  const rgba = UTIF.toRGBA8(page)
  if (!page.width || !page.height || rgba.length < page.width * page.height * 4)
    throw new DecodeError('This kind of TIFF compression is not supported.')
  const data = new ImageData(new Uint8ClampedArray(rgba), page.width, page.height)
  return fromBitmap(await createImageBitmap(data), 'tiff')
}

/**
 * Open any supported image. The browser's own decoder is tried first; HEIC and
 * TIFF fall back to bundled decoders that load only when needed.
 */
export async function decodeImage(file: File, ignoreOrientation = false): Promise<Decoded> {
  const kind = inputKind(file.name, file.type)
  if (kind === 'svg') return decodeSvg(file)
  let blob: Blob = file
  if (ignoreOrientation && kind === 'jpeg') {
    const fixed = jpegWithoutOrientation(new Uint8Array(await file.arrayBuffer()))
    if (fixed) blob = new Blob([fixed.buffer as ArrayBuffer], { type: 'image/jpeg' })
  }
  try {
    const bitmap = await createImageBitmap(blob, {
      imageOrientation: ignoreOrientation ? 'none' : 'from-image',
    })
    return fromBitmap(bitmap, kind)
  } catch {
    // fall through to the fallbacks
  }
  if (kind === 'heic') return decodeHeic(file)
  if (kind === 'tiff') return decodeTiff(file)
  // Some formats (ICO in some browsers) open in an <img> but not createImageBitmap
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImg(url)
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      kind,
      vector: false,
      close: () => {},
    }
  } catch {
    throw new DecodeError("This file isn't an image the browser can open.")
  } finally {
    URL.revokeObjectURL(url)
  }
}
