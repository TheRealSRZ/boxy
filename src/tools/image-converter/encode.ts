import { DecodeError, MAX_PIXELS, type Decoded } from '../../lib/imageDecode'
import { applyTransparency } from './transparency'
import {
  cssFilter,
  encodeIco,
  FORMATS,
  fitToSize,
  inputKind,
  outputName,
  parseSizeList,
  plan,
  resolveFormat,
  transparencyOptions,
  wantsTransparency,
  watermarkLayout,
  type EncodableFormat,
  type ImageOptions,
  type Plan,
} from './logic'

type Canvas = OffscreenCanvas | HTMLCanvasElement
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

function makeCanvas(w: number, h: number): Canvas {
  // Canvases this big would use gigabytes and can crash the tab
  if (w * h > MAX_PIXELS)
    throw new DecodeError(
      'The result would be too big (over 100 megapixels). Choose a smaller size.',
    )
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function context(c: Canvas): Ctx {
  const ctx = c.getContext('2d') as Ctx | null
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  return ctx
}

function toBlob(c: Canvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality })
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), type, quality),
  )
}

let nativeAvif = false
let support: Promise<Record<EncodableFormat, boolean>> | undefined

/** Which formats this browser can write. A browser that can't returns PNG instead. */
export function encoderSupport(): Promise<Record<EncodableFormat, boolean>> {
  support ??= (async () => {
    const c = makeCanvas(2, 2)
    context(c).fillRect(0, 0, 1, 1)
    const can = async (mime: string) => {
      try {
        return (await toBlob(c, mime, 0.5)).type === mime
      } catch {
        return false
      }
    }
    const [webp, avif] = await Promise.all([can('image/webp'), can('image/avif')])
    nativeAvif = avif
    // Browsers that can't write AVIF use a bundled encoder instead
    return { jpeg: true, png: true, webp, avif: true, ico: true }
  })()
  return support
}

/** Crop, rotate and flip into a new canvas; returns the source itself when nothing changes */
function turn(
  d: Decoded,
  p: Plan,
  o: ImageOptions,
): { img: CanvasImageSource; w: number; h: number } {
  const a = o.advanced
  const untouched =
    p.crop.x === 0 &&
    p.crop.y === 0 &&
    p.crop.w === d.width &&
    p.crop.h === d.height &&
    a.rotate === 0 &&
    !a.flipH &&
    !a.flipV
  if (untouched) return { img: d.source, w: d.width, h: d.height }
  const c = makeCanvas(p.turnedW, p.turnedH)
  const ctx = context(c)
  ctx.translate(p.turnedW / 2, p.turnedH / 2)
  // Flip after rotating, so "flip horizontally" mirrors what you see
  ctx.scale(a.flipH ? -1 : 1, a.flipV ? -1 : 1)
  ctx.rotate((a.rotate * Math.PI) / 180)
  ctx.drawImage(
    d.source,
    p.crop.x,
    p.crop.y,
    p.crop.w,
    p.crop.h,
    -p.crop.w / 2,
    -p.crop.h / 2,
    p.crop.w,
    p.crop.h,
  )
  return { img: c, w: p.turnedW, h: p.turnedH }
}

/**
 * Shrinking a photo a lot in one step looks grainy. Halve it in steps until it's
 * within 2x of the target, then do the last step.
 */
function stepDown(
  img: CanvasImageSource,
  src: { x: number; y: number; w: number; h: number },
  dw: number,
  dh: number,
  quality: ImageSmoothingQuality,
) {
  let cur = img
  let r = { ...src }
  while (r.w / 2 >= dw && r.h / 2 >= dh && r.w > 2 && r.h > 2) {
    const w = Math.max(1, Math.round(r.w / 2))
    const h = Math.max(1, Math.round(r.h / 2))
    const c = makeCanvas(w, h)
    const ctx = context(c)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = quality
    ctx.drawImage(cur, r.x, r.y, r.w, r.h, 0, 0, w, h)
    cur = c
    r = { x: 0, y: 0, w, h }
  }
  return { img: cur, src: r }
}

/**
 * Draw one image with every setting applied. `scale` shrinks the result for the
 * live preview, keeping it looking the same.
 */
export function render(
  d: Decoded,
  o: ImageOptions,
  format: EncodableFormat,
  widthOverride?: number,
  scale = 1,
): Canvas {
  const a = o.advanced
  // Vector images can always be drawn bigger without blur
  const p = plan(
    d.width,
    d.height,
    d.vector ? { ...o, advanced: { ...a, noEnlarge: false } } : o,
    widthOverride,
  )
  const turned = turn(d, p, o)
  const outW = Math.max(1, Math.round(p.outW * scale))
  const outH = Math.max(1, Math.round(p.outH * scale))
  const dst = {
    x: p.dst.x * scale,
    y: p.dst.y * scale,
    w: Math.max(1, p.dst.w * scale),
    h: Math.max(1, p.dst.h * scale),
  }

  const canvas = makeCanvas(outW, outH)
  const ctx = context(canvas)
  const alpha = FORMATS[format].alpha
  if (!alpha) {
    // JPG has no transparency: fill with the background colour
    ctx.fillStyle = a.background
    ctx.fillRect(0, 0, outW, outH)
  } else if (p.padded && !a.transparentPad) {
    ctx.fillStyle = a.background
    ctx.fillRect(0, 0, outW, outH)
  }

  const pixelated = a.smoothing === 'pixelated'
  let img = turned.img
  let src = p.src
  if (!pixelated && !d.vector)
    ({ img, src } = stepDown(img, src, dst.w, dst.h, a.smoothing as ImageSmoothingQuality))

  ctx.imageSmoothingEnabled = !pixelated
  if (!pixelated) ctx.imageSmoothingQuality = a.smoothing as ImageSmoothingQuality
  // A filter only touches what's drawn after it, so the background stays as chosen
  const filter = cssFilter({ ...a, blur: a.blur * scale })
  if (filter !== 'none') ctx.filter = filter
  ctx.drawImage(img, src.x, src.y, src.w, src.h, dst.x, dst.y, dst.w, dst.h)
  ctx.filter = 'none'

  // Transparency works on the picture's own pixels, not on padding around it.
  // JPG can't store it, so it's skipped there.
  if (alpha && wantsTransparency(a)) {
    const x = Math.max(0, Math.round(dst.x))
    const y = Math.max(0, Math.round(dst.y))
    const w = Math.min(outW - x, Math.round(dst.w))
    const h = Math.min(outH - y, Math.round(dst.h))
    if (w > 0 && h > 0) {
      const pixels = ctx.getImageData(x, y, w, h)
      applyTransparency(pixels.data, w, h, transparencyOptions(a))
      ctx.putImageData(pixels, x, y)
    }
  }

  const text = a.watermarkText.trim()
  if (text) {
    const wm = watermarkLayout(outW, outH, a)
    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(100, a.watermarkOpacity)) / 100
    ctx.font = `600 ${wm.fontPx}px system-ui, -apple-system, "Segoe UI", sans-serif`
    ctx.textAlign = wm.align
    ctx.textBaseline = wm.baseline
    // A soft shadow keeps the text readable on light and dark photos
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = Math.max(1, wm.fontPx / 8)
    ctx.fillStyle = a.watermarkColor
    ctx.fillText(text, wm.x, wm.y)
    ctx.restore()
  }
  return canvas
}

/** Square icon of one size: the picture fitted inside, centred, with transparency around it */
async function icoEntry(master: Canvas, size: number) {
  const s = Math.min(size / master.width, size / master.height)
  const w = Math.max(1, Math.round(master.width * s))
  const h = Math.max(1, Math.round(master.height * s))
  const { img, src } = stepDown(
    master,
    { x: 0, y: 0, w: master.width, h: master.height },
    w,
    h,
    'high',
  )
  const c = makeCanvas(size, size)
  const ctx = context(c)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    img,
    src.x,
    src.y,
    src.w,
    src.h,
    Math.round((size - w) / 2),
    Math.round((size - h) / 2),
    w,
    h,
  )
  const png = new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer())
  return { size, png }
}

/** AVIF through libavif compiled to WebAssembly (about 3.5 MB, loaded on first use) */
async function avifWasm(canvas: Canvas, quality: number): Promise<Blob> {
  const { default: encodeAvif } = await import('@jsquash/avif/encode.js')
  const data = context(canvas).getImageData(0, 0, canvas.width, canvas.height)
  const bytes = await encodeAvif(data, { quality: Math.round(quality * 100), speed: 7 })
  return new Blob([bytes], { type: 'image/avif' })
}

export interface Output {
  name: string
  blob: Blob
  width: number
  height: number
  format: EncodableFormat
  /** The original was kept because the result came out bigger */
  kept?: boolean
  /** With a target size: whether it was reached, and at what quality */
  fits?: boolean
  quality?: number
}

/** Encode a rendered canvas in the chosen format and quality */
async function encode(canvas: Canvas, format: EncodableFormat, o: ImageOptions) {
  if (format === 'ico') {
    const sizes = parseSizeList(o.advanced.icoSizes, 256)
    const list = sizes.length ? sizes : [16, 32, 48, 256]
    const entries = []
    for (const size of list) entries.push(await icoEntry(canvas, size))
    const bytes = encodeIco(entries)
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'image/x-icon' }),
      width: list[list.length - 1],
      height: list[list.length - 1],
    }
  }
  const { mime, lossy } = FORMATS[format]
  const base = { width: canvas.width, height: canvas.height }
  const target = o.advanced.targetKB
  const write = (q: number) =>
    format === 'avif' && !nativeAvif ? avifWasm(canvas, q) : toBlob(canvas, mime, q)
  if (lossy && target > 0) {
    const r = await fitToSize(write, target * 1024)
    return { ...base, blob: r.result, fits: r.fits, quality: Math.round(r.quality * 100) }
  }
  if (!lossy) return { ...base, blob: await toBlob(canvas, mime) }
  return { ...base, blob: await write(o.quality / 100) }
}

/**
 * Convert one file. Returns one output, or one per width when "several widths" is set.
 * `n` is the file's number in the list, for the {n} token.
 */
export async function convert(
  file: File,
  d: Decoded,
  o: ImageOptions,
  n: number,
): Promise<Output[]> {
  const can = await encoderSupport()
  const kind = inputKind(file.name, file.type)
  const format = resolveFormat(o.format, kind, (f) => can[f])
  const widths = format === 'ico' ? [] : parseSizeList(o.advanced.extraWidths)
  const runs: (number | undefined)[] = widths.length ? widths : [undefined]
  // Each width needs its own name
  let pattern = o.advanced.namePattern.trim() || '{name}'
  if (widths.length > 1 && !/\{w\}/i.test(pattern)) pattern += '-{w}w'

  const out: Output[] = []
  for (const w of runs) {
    const canvas = render(d, o, format, w)
    const r = await encode(canvas, format, o)
    const name = outputName(file.name, pattern, { w: r.width, h: r.height, format, n })
    const sameFormat = kind === format
    if (o.advanced.skipIfLarger && sameFormat && r.blob.size >= file.size)
      out.push({ name, format, blob: file, width: d.width, height: d.height, kept: true })
    else out.push({ ...r, name, format })
  }
  return out
}
