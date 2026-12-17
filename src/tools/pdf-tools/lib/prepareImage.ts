/** Turn any picture into JPG or PNG bytes pdf-lib can put in a PDF. Needs a browser. */
import { decodeImage } from '../../../lib/imageDecode'
import { inputKind, jpegOrientation } from '../../../lib/imageFile'
import type { ImagesOptions, PreparedImage } from './images'

/** Kinds that can have see-through parts, so they're checked before saving as JPG */
const MAY_HAVE_ALPHA = new Set(['png', 'webp', 'avif', 'gif', 'svg', 'ico', 'tiff', 'bmp', 'other'])

/** SVGs are drawn this big on the long side so they stay sharp */
const VECTOR_SIDE = 2400

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error('Your browser ran out of memory for this picture.')),
      type,
      quality,
    ),
  )
}

function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true
  return false
}

/**
 * JPG and PNG files go in as they are, so nothing is lost; a JPG that's
 * turned by its camera is turned on the page. Other pictures, and every
 * picture when "make the file smaller" is on, are redrawn and saved as JPG
 * (or PNG when they have see-through parts).
 */
export async function prepareImage(file: File, o: ImagesOptions): Promise<PreparedImage> {
  const kind = inputKind(file.name, file.type)
  let original: PreparedImage | null = null
  if (kind === 'jpeg' || kind === 'png') {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (kind === 'png' && isPng(bytes)) original = { bytes, type: 'png', orientation: 1 }
    if (kind === 'jpeg' && isJpeg(bytes)) {
      const turn = jpegOrientation(bytes)
      // Mirrored photos (2, 4, 5, 7) are rare: they're redrawn instead
      if (turn === 1 || turn === 3 || turn === 6 || turn === 8)
        original = { bytes, type: 'jpg', orientation: turn }
    }
    if (original && !o.compress) return original
  }

  const d = await decodeImage(file)
  try {
    let scale = d.vector ? VECTOR_SIDE / Math.max(d.width, d.height) : 1
    if (o.compress && o.maxSide > 0)
      scale = Math.min(scale, o.maxSide / Math.max(d.width, d.height))
    const w = Math.max(1, Math.round(d.width * scale))
    const h = Math.max(1, Math.round(d.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Your browser ran out of memory for this picture.')
    if (o.compress) {
      // JPG has no see-through parts: put the page colour behind them
      ctx.fillStyle = o.background
      ctx.fillRect(0, 0, w, h)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(d.source, 0, 0, w, h)
    const png = !o.compress && MAY_HAVE_ALPHA.has(kind) && hasAlpha(ctx, w, h)
    const blob = png
      ? await canvasBlob(canvas, 'image/png')
      : await canvasBlob(canvas, 'image/jpeg', o.compress ? o.quality / 100 : 0.92)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    // Smaller is the point of compressing: keep the original if it's smaller anyway
    if (original && original.type === 'jpg' && original.bytes.length <= bytes.length)
      return original
    return { bytes, type: png ? 'png' : 'jpg', orientation: 1 }
  } finally {
    d.close()
  }
}
