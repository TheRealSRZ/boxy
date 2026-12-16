/** Pure logic for the image converter: no DOM, so it can be unit tested. */
import type { TransparencyMode, TransparencyOptions } from './transparency'

export type OutputFormat = 'keep' | 'jpeg' | 'png' | 'webp' | 'avif' | 'ico'
export type EncodableFormat = Exclude<OutputFormat, 'keep'>
export type ResizeMode = 'none' | 'percent' | 'fit' | 'width' | 'height'
export type FitMode = 'contain' | 'cover' | 'stretch' | 'pad'
export type Anchor =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'
export type Smoothing = 'high' | 'medium' | 'low' | 'pixelated'
export type Rotation = 0 | 90 | 180 | 270

export interface AdvancedImageOptions {
  /** How a W x H box is filled when resizing to fit a box */
  fit: FitMode
  /** Where the image sits for "fill" (crop) and "pad" */
  anchor: Anchor
  /** Never scale an image up past its own size */
  noEnlarge: boolean
  /** Fill for transparent areas in JPG output, and for padding */
  background: string
  /** Pad with transparency instead of the background colour, where the format allows */
  transparentPad: boolean
  /** Crop before resizing, in % of each side */
  cropTop: number
  cropRight: number
  cropBottom: number
  cropLeft: number
  rotate: Rotation
  flipH: boolean
  flipV: boolean
  /** Use the pixels as stored, ignoring the camera's rotation flag */
  ignoreOrientation: boolean
  grayscale: boolean
  sepia: boolean
  invert: boolean
  /** 100 = unchanged */
  brightness: number
  contrast: number
  saturation: number
  /** Blur radius in px */
  blur: number
  smoothing: Smoothing
  /** Make the background (or everything but it) transparent, by colour */
  transparency: TransparencyMode
  keyAuto: boolean
  keyColor: string
  keyTolerance: number
  keySoftness: number
  keyConnected: boolean
  keyCleanEdges: boolean
  /** Opacity of the whole image, 0-100 */
  opacity: number
  watermarkText: string
  watermarkAnchor: Anchor
  /** Text height as % of the image's shorter side */
  watermarkSize: number
  /** 0-100 */
  watermarkOpacity: number
  watermarkColor: string
  /** Export each image at every one of these widths, e.g. "320, 640, 1280" */
  extraWidths: string
  /** Aim for files no bigger than this, in KB (JPG, WebP, AVIF). 0 = off */
  targetKB: number
  /** Keep the original when the result is bigger and the format is unchanged */
  skipIfLarger: boolean
  /** Tokens {name} {w} {h} {format} {n} */
  namePattern: string
  /** Sizes inside an .ico file */
  icoSizes: string
}

export interface ImageOptions {
  format: OutputFormat
  /** 1-100, for JPG, WebP and AVIF */
  quality: number
  resize: ResizeMode
  percent: number
  width: number
  height: number
  advanced: AdvancedImageOptions
}

export const DEFAULT_IMAGE_ADVANCED: AdvancedImageOptions = {
  fit: 'contain',
  anchor: 'center',
  noEnlarge: true,
  background: '#ffffff',
  transparentPad: false,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
  ignoreOrientation: false,
  grayscale: false,
  sepia: false,
  invert: false,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  smoothing: 'high',
  transparency: 'off',
  keyAuto: true,
  keyColor: '#ffffff',
  keyTolerance: 10,
  keySoftness: 8,
  keyConnected: true,
  keyCleanEdges: true,
  opacity: 100,
  watermarkText: '',
  watermarkAnchor: 'bottom-right',
  watermarkSize: 4,
  watermarkOpacity: 60,
  watermarkColor: '#ffffff',
  extraWidths: '',
  targetKB: 0,
  skipIfLarger: false,
  namePattern: '{name}',
  icoSizes: '16, 32, 48, 256',
}

export const DEFAULT_IMAGE_OPTIONS: ImageOptions = {
  format: 'webp',
  quality: 85,
  resize: 'none',
  percent: 50,
  width: 1920,
  height: 1080,
  advanced: DEFAULT_IMAGE_ADVANCED,
}

export const FORMATS: Record<
  EncodableFormat,
  { label: string; mime: string; ext: string; lossy: boolean; alpha: boolean }
> = {
  jpeg: { label: 'JPG', mime: 'image/jpeg', ext: 'jpg', lossy: true, alpha: false },
  png: { label: 'PNG', mime: 'image/png', ext: 'png', lossy: false, alpha: true },
  webp: { label: 'WebP', mime: 'image/webp', ext: 'webp', lossy: true, alpha: true },
  avif: { label: 'AVIF', mime: 'image/avif', ext: 'avif', lossy: true, alpha: true },
  ico: { label: 'ICO (icon)', mime: 'image/x-icon', ext: 'ico', lossy: false, alpha: true },
}

/** What the input file is, from its type or extension */
export type InputKind =
  'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'bmp' | 'svg' | 'ico' | 'heic' | 'tiff' | 'other'

export function inputKind(name: string, type = ''): InputKind {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const t = type.toLowerCase()
  if (t === 'image/jpeg' || ['jpg', 'jpeg', 'jpe', 'jfif'].includes(ext)) return 'jpeg'
  if (t === 'image/png' || ext === 'png') return 'png'
  if (t === 'image/webp' || ext === 'webp') return 'webp'
  if (t === 'image/avif' || ext === 'avif') return 'avif'
  if (t === 'image/gif' || ext === 'gif') return 'gif'
  if (t === 'image/bmp' || ext === 'bmp') return 'bmp'
  if (t === 'image/svg+xml' || ext === 'svg') return 'svg'
  if (t === 'image/x-icon' || t === 'image/vnd.microsoft.icon' || ext === 'ico') return 'ico'
  if (t === 'image/heic' || t === 'image/heif' || ['heic', 'heif'].includes(ext)) return 'heic'
  if (t === 'image/tiff' || ['tif', 'tiff'].includes(ext)) return 'tiff'
  return 'other'
}

export const ACCEPT =
  'image/*,.heic,.heif,.tif,.tiff,.avif,.webp,.jpg,.jpeg,.jfif,.png,.gif,.bmp,.svg,.ico'

/** Which format a file is saved as. "keep" keeps it where the browser can write it. */
export function resolveFormat(
  format: OutputFormat,
  kind: InputKind,
  canEncode: (f: EncodableFormat) => boolean,
): EncodableFormat {
  // A format this browser can't write (say AVIF from a preset) falls back to WebP, then JPG
  if (format !== 'keep') return canEncode(format) ? format : canEncode('webp') ? 'webp' : 'jpeg'
  if ((kind === 'jpeg' || kind === 'png' || kind === 'webp' || kind === 'avif') && canEncode(kind))
    return kind
  if (kind === 'ico') return 'ico'
  // Phone photos and scans become JPG; everything else (GIF, BMP, SVG…) PNG
  return kind === 'heic' ? 'jpeg' : 'png'
}

/** "320, 640 1280" -> [320, 640, 1280]: whole numbers > 0, sorted, no repeats */
export function parseSizeList(s: string, max = 20000): number[] {
  const nums = s
    .split(/[\s,;]+/)
    .map((x) => Math.round(Number(x)))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= max)
  return [...new Set(nums)].sort((a, b) => a - b)
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Plan {
  /** Crop of the oriented source, in source pixels */
  crop: Rect
  /** Size after crop and rotation, before resizing */
  turnedW: number
  turnedH: number
  /** Part of the turned image that is drawn */
  src: Rect
  /** Where it lands on the output */
  dst: Rect
  outW: number
  outH: number
  /** True when part of the output is padding */
  padded: boolean
}

function anchorFactors(a: Anchor): [number, number] {
  const fx = a.endsWith('left') ? 0 : a.endsWith('right') ? 1 : 0.5
  const fy = a.startsWith('top') ? 0 : a.startsWith('bottom') ? 1 : 0.5
  return [fx, fy]
}

const clampPct = (n: number) => Math.max(0, Math.min(99, Number(n) || 0))

/**
 * Work out crop, rotation and resize for one image.
 * `widthOverride` comes from the "several widths" option.
 */
export function plan(srcW: number, srcH: number, o: ImageOptions, widthOverride?: number): Plan {
  const a = o.advanced
  // Crop first, in % of each side; never crop away everything
  let l = clampPct(a.cropLeft)
  let r = clampPct(a.cropRight)
  let t = clampPct(a.cropTop)
  let b = clampPct(a.cropBottom)
  if (l + r > 99) r = 99 - l
  if (t + b > 99) b = 99 - t
  const crop: Rect = {
    x: Math.round((srcW * l) / 100),
    y: Math.round((srcH * t) / 100),
    w: Math.max(1, Math.round((srcW * (100 - l - r)) / 100)),
    h: Math.max(1, Math.round((srcH * (100 - t - b)) / 100)),
  }
  const sideways = a.rotate === 90 || a.rotate === 270
  const tw = sideways ? crop.h : crop.w
  const th = sideways ? crop.w : crop.h

  const whole: Rect = { x: 0, y: 0, w: tw, h: th }
  const keep = (w: number, h: number, scale: number) => {
    const s = a.noEnlarge ? Math.min(scale, 1) : scale
    const outW = Math.max(1, Math.round(w * s))
    const outH = Math.max(1, Math.round(h * s))
    return { src: whole, dst: { x: 0, y: 0, w: outW, h: outH }, outW, outH, padded: false }
  }

  let geometry: Omit<Plan, 'crop' | 'turnedW' | 'turnedH'>
  if (widthOverride) geometry = keep(tw, th, widthOverride / tw)
  else if (o.resize === 'percent') geometry = keep(tw, th, Math.max(1, o.percent) / 100)
  else if (o.resize === 'width') geometry = keep(tw, th, Math.max(1, o.width) / tw)
  else if (o.resize === 'height') geometry = keep(tw, th, Math.max(1, o.height) / th)
  else if (o.resize === 'fit') {
    const W = Math.max(1, Math.round(o.width))
    const H = Math.max(1, Math.round(o.height))
    const [fx, fy] = anchorFactors(a.anchor)
    if (a.fit === 'contain') geometry = keep(tw, th, Math.min(W / tw, H / th))
    else if (a.fit === 'stretch')
      geometry = { src: whole, dst: { x: 0, y: 0, w: W, h: H }, outW: W, outH: H, padded: false }
    else if (a.fit === 'cover') {
      // Take the largest W:H region of the image, placed by the anchor
      const s = Math.max(W / tw, H / th)
      const sw = Math.min(tw, W / s)
      const sh = Math.min(th, H / s)
      geometry = {
        src: { x: (tw - sw) * fx, y: (th - sh) * fy, w: sw, h: sh },
        dst: { x: 0, y: 0, w: W, h: H },
        outW: W,
        outH: H,
        padded: false,
      }
    } else {
      // pad: fit inside W x H, then fill the rest
      let s = Math.min(W / tw, H / th)
      if (a.noEnlarge) s = Math.min(s, 1)
      const dw = Math.max(1, Math.round(tw * s))
      const dh = Math.max(1, Math.round(th * s))
      geometry = {
        src: whole,
        dst: { x: Math.round((W - dw) * fx), y: Math.round((H - dh) * fy), w: dw, h: dh },
        outW: W,
        outH: H,
        padded: dw < W || dh < H,
      }
    }
  } else
    geometry = { src: whole, dst: { x: 0, y: 0, w: tw, h: th }, outW: tw, outH: th, padded: false }

  return { crop, turnedW: tw, turnedH: th, ...geometry }
}

/** CSS filter string for canvas, or "none" */
export function cssFilter(a: AdvancedImageOptions): string {
  const parts: string[] = []
  if (a.grayscale) parts.push('grayscale(1)')
  if (a.sepia) parts.push('sepia(1)')
  if (a.invert) parts.push('invert(1)')
  if (a.brightness !== 100) parts.push(`brightness(${a.brightness}%)`)
  if (a.contrast !== 100) parts.push(`contrast(${a.contrast}%)`)
  if (a.saturation !== 100) parts.push(`saturate(${a.saturation}%)`)
  if (a.blur > 0) parts.push(`blur(${a.blur}px)`)
  return parts.length ? parts.join(' ') : 'none'
}

export interface WatermarkLayout {
  x: number
  y: number
  fontPx: number
  align: 'left' | 'center' | 'right'
  baseline: 'top' | 'middle' | 'bottom'
}

export function watermarkLayout(w: number, h: number, a: AdvancedImageOptions): WatermarkLayout {
  const fontPx = Math.max(8, Math.round((Math.min(w, h) * Math.max(1, a.watermarkSize)) / 100))
  const margin = Math.round(fontPx * 0.6)
  const [fx, fy] = anchorFactors(a.watermarkAnchor)
  return {
    x: fx === 0 ? margin : fx === 1 ? w - margin : w / 2,
    y: fy === 0 ? margin : fy === 1 ? h - margin : h / 2,
    fontPx,
    align: fx === 0 ? 'left' : fx === 1 ? 'right' : 'center',
    baseline: fy === 0 ? 'top' : fy === 1 ? 'bottom' : 'middle',
  }
}

/** Output file name. Tokens: {name} {w} {h} {format} {n} */
export function outputName(
  original: string,
  pattern: string,
  t: { w: number; h: number; format: EncodableFormat; n: number },
): string {
  const dot = original.lastIndexOf('.')
  const base = dot > 0 ? original.slice(0, dot) : original
  const p = pattern.trim() || '{name}'
  const name = p.replace(/\{(name|w|h|format|n)\}/gi, (_, k: string) => {
    switch (k.toLowerCase()) {
      case 'name':
        return base
      case 'w':
        return String(t.w)
      case 'h':
        return String(t.h)
      case 'format':
        return FORMATS[t.format].ext
      default:
        return String(t.n)
    }
  })
  // oxlint-disable-next-line no-control-regex
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'image'
  return `${safe}.${FORMATS[t.format].ext}`
}

/**
 * Build an .ico file from PNG images. Each entry: its pixel size (1-256) and PNG bytes.
 * Windows Vista and later read PNG-compressed icons.
 */
export function encodeIco(entries: { size: number; png: Uint8Array }[]): Uint8Array {
  const headerSize = 6 + 16 * entries.length
  const total = headerSize + entries.reduce((s, e) => s + e.png.length, 0)
  const out = new Uint8Array(total)
  const v = new DataView(out.buffer)
  v.setUint16(0, 0, true) // reserved
  v.setUint16(2, 1, true) // 1 = icon
  v.setUint16(4, entries.length, true)
  let offset = headerSize
  entries.forEach((e, i) => {
    const at = 6 + i * 16
    const px = e.size >= 256 ? 0 : e.size // 0 means 256
    v.setUint8(at, px)
    v.setUint8(at + 1, px)
    v.setUint8(at + 2, 0) // palette colours
    v.setUint8(at + 3, 0) // reserved
    v.setUint16(at + 4, 1, true) // colour planes
    v.setUint16(at + 6, 32, true) // bits per pixel
    v.setUint32(at + 8, e.png.length, true)
    v.setUint32(at + 12, offset, true)
    out.set(e.png, offset)
    offset += e.png.length
  })
  return out
}

/**
 * Find the highest quality whose file fits in maxBytes, by binary search.
 * Returns the best fit, or the smallest result if even the lowest quality is too big.
 */
export async function fitToSize<T extends { size: number }>(
  encode: (quality: number) => Promise<T>,
  maxBytes: number,
  steps = 7,
): Promise<{ result: T; quality: number; fits: boolean }> {
  let lo = 0.05
  let hi = 0.95
  let best: { result: T; quality: number } | undefined
  let smallest: { result: T; quality: number } | undefined
  for (let i = 0; i < steps; i++) {
    const q = i === 0 ? hi : (lo + hi) / 2
    const r = await encode(q)
    if (!smallest || r.size < smallest.result.size) smallest = { result: r, quality: q }
    if (r.size <= maxBytes) {
      if (!best || q > best.quality) best = { result: r, quality: q }
      if (i === 0) break // top quality already fits
      lo = q
    } else hi = q
  }
  if (best) return { ...best, fits: true }
  const low = await encode(0.05)
  const pick =
    smallest && smallest.result.size <= low.size ? smallest : { result: low, quality: 0.05 }
  return { ...pick, fits: pick.result.size <= maxBytes }
}

/** How many advanced settings are changed from their defaults */
export function countImageAdvanced(a: AdvancedImageOptions): number {
  const d = DEFAULT_IMAGE_ADVANCED
  let n = 0
  for (const key of Object.keys(d) as (keyof AdvancedImageOptions)[]) {
    // The colour settings only count while transparency is on
    if (key.startsWith('key')) continue
    if (key === 'icoSizes' || key === 'smoothing') {
      if (a[key] !== d[key]) n++
      continue
    }
    if (key.startsWith('watermark') && key !== 'watermarkText') continue
    if (key === 'anchor' && a.fit !== 'cover' && a.fit !== 'pad') continue
    if (key === 'transparentPad' && a.fit !== 'pad') continue
    if (key === 'namePattern') {
      if (a.namePattern.trim() !== '{name}' && a.namePattern.trim() !== '') n++
      continue
    }
    if (key === 'watermarkText') {
      if (a.watermarkText.trim()) n++
      continue
    }
    if (key === 'extraWidths') {
      if (parseSizeList(a.extraWidths).length) n++
      continue
    }
    if (a[key] !== d[key]) n++
  }
  return n
}

/**
 * A copy of a JPEG with its EXIF orientation set to 1 ("as stored"), so the
 * browser draws the pixels without turning them. Returns null when the file has
 * no orientation to change. Browsers don't all honour imageOrientation: 'none'.
 */
export function jpegWithoutOrientation(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let i = 2
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1]
    if (marker === 0xda || marker === 0xd9) return null // image data starts: no EXIF found
    const len = (bytes[i + 2] << 8) | bytes[i + 3]
    const isExif =
      marker === 0xe1 && String.fromCharCode(...bytes.subarray(i + 4, i + 10)) === 'Exif\0\0'
    if (isExif) {
      const tiff = i + 10
      const end = Math.min(bytes.length, i + 2 + len)
      const le = bytes[tiff] === 0x49 // "II" = little endian
      const u16 = (o: number) =>
        le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]
      const u32 = (o: number) =>
        le
          ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
          : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0
      const ifd = tiff + u32(tiff + 4)
      if (ifd + 2 > end) return null
      const count = u16(ifd)
      for (let k = 0; k < count; k++) {
        const entry = ifd + 2 + k * 12
        if (entry + 12 > end) return null
        if (u16(entry) !== 0x0112) continue
        const at = entry + 8
        if (u16(at) === 1) return null
        const out = bytes.slice()
        out[at] = le ? 1 : 0
        out[at + 1] = le ? 0 : 1
        return out
      }
      return null
    }
    i += 2 + len
  }
  return null
}

/** The transparency settings in the shape applyTransparency takes */
export function transparencyOptions(a: AdvancedImageOptions): TransparencyOptions {
  return {
    mode: a.transparency,
    keyAuto: a.keyAuto,
    keyColor: a.keyColor,
    tolerance: a.keyTolerance,
    softness: a.keySoftness,
    connectedOnly: a.keyConnected,
    cleanEdges: a.keyCleanEdges,
    opacity: a.opacity,
  }
}

/** Whether any setting asks for transparent pixels */
export function wantsTransparency(a: AdvancedImageOptions): boolean {
  return a.transparency !== 'off' || a.opacity < 100
}
