import { describe, expect, it } from 'vitest'
import {
  countImageAdvanced,
  cssFilter,
  DEFAULT_IMAGE_ADVANCED,
  DEFAULT_IMAGE_OPTIONS,
  encodeIco,
  fitToSize,
  inputKind,
  outputName,
  parseSizeList,
  plan,
  jpegWithoutOrientation,
  resolveFormat,
  watermarkLayout,
  type AdvancedImageOptions,
  type ImageOptions,
} from './logic'

const opts = (
  o: Partial<ImageOptions> = {},
  a: Partial<AdvancedImageOptions> = {},
): ImageOptions => ({
  ...DEFAULT_IMAGE_OPTIONS,
  ...o,
  advanced: { ...DEFAULT_IMAGE_ADVANCED, ...a },
})
const size = (p: ReturnType<typeof plan>) => [p.outW, p.outH]

describe('inputKind and resolveFormat', () => {
  it('detects formats from type or extension', () => {
    expect(inputKind('a.JPG')).toBe('jpeg')
    expect(inputKind('x', 'image/png')).toBe('png')
    expect(inputKind('IMG_0001.HEIC')).toBe('heic')
    expect(inputKind('scan.tif')).toBe('tiff')
    expect(inputKind('logo.svg')).toBe('svg')
    expect(inputKind('notes.txt')).toBe('other')
  })

  it('keeps the format where it can, otherwise picks a sensible one', () => {
    const all = () => true
    const noAvif = (f: string) => f !== 'avif'
    expect(resolveFormat('keep', 'jpeg', all)).toBe('jpeg')
    expect(resolveFormat('keep', 'avif', noAvif)).toBe('png')
    expect(resolveFormat('keep', 'heic', all)).toBe('jpeg')
    expect(resolveFormat('keep', 'gif', all)).toBe('png')
    expect(resolveFormat('keep', 'ico', all)).toBe('ico')
    expect(resolveFormat('webp', 'heic', all)).toBe('webp')
    expect(resolveFormat('avif', 'png', noAvif)).toBe('webp')
    expect(resolveFormat('avif', 'png', (f) => f === 'jpeg' || f === 'png')).toBe('jpeg')
  })
})

describe('plan: resizing', () => {
  it('leaves size alone by default', () => {
    expect(size(plan(4000, 3000, opts()))).toEqual([4000, 3000])
  })

  it('scales by percent, width and height, keeping the aspect ratio', () => {
    expect(size(plan(4000, 3000, opts({ resize: 'percent', percent: 25 })))).toEqual([1000, 750])
    expect(size(plan(4000, 3000, opts({ resize: 'width', width: 1200 })))).toEqual([1200, 900])
    expect(size(plan(4000, 3000, opts({ resize: 'height', height: 600 })))).toEqual([800, 600])
  })

  it('fits inside a box', () => {
    expect(size(plan(4000, 3000, opts({ resize: 'fit', width: 1920, height: 1080 })))).toEqual([
      1440, 1080,
    ])
    expect(size(plan(3000, 4000, opts({ resize: 'fit', width: 1920, height: 1080 })))).toEqual([
      810, 1080,
    ])
  })

  it("doesn't enlarge small images unless allowed", () => {
    expect(size(plan(800, 600, opts({ resize: 'width', width: 1600 })))).toEqual([800, 600])
    expect(
      size(plan(800, 600, opts({ resize: 'width', width: 1600 }, { noEnlarge: false }))),
    ).toEqual([1600, 1200])
    expect(size(plan(800, 600, opts({ resize: 'percent', percent: 200 })))).toEqual([800, 600])
  })

  it('fills a box by cropping, placed by the anchor', () => {
    const p = plan(4000, 3000, opts({ resize: 'fit', width: 1000, height: 1000 }, { fit: 'cover' }))
    expect(size(p)).toEqual([1000, 1000])
    expect(p.src).toEqual({ x: 500, y: 0, w: 3000, h: 3000 })
    const left = plan(
      4000,
      3000,
      opts({ resize: 'fit', width: 1000, height: 1000 }, { fit: 'cover', anchor: 'left' }),
    )
    expect(left.src.x).toBe(0)
    const tall = plan(
      1000,
      2000,
      opts({ resize: 'fit', width: 500, height: 500 }, { fit: 'cover', anchor: 'bottom' }),
    )
    expect(tall.src).toEqual({ x: 0, y: 1000, w: 1000, h: 1000 })
  })

  it('stretches to an exact size', () => {
    const p = plan(4000, 3000, opts({ resize: 'fit', width: 500, height: 500 }, { fit: 'stretch' }))
    expect(size(p)).toEqual([500, 500])
    expect(p.dst).toEqual({ x: 0, y: 0, w: 500, h: 500 })
  })

  it('pads to an exact size', () => {
    const p = plan(4000, 2000, opts({ resize: 'fit', width: 1000, height: 1000 }, { fit: 'pad' }))
    expect(size(p)).toEqual([1000, 1000])
    expect(p.dst).toEqual({ x: 0, y: 250, w: 1000, h: 500 })
    expect(p.padded).toBe(true)
    const top = plan(
      4000,
      2000,
      opts({ resize: 'fit', width: 1000, height: 1000 }, { fit: 'pad', anchor: 'top' }),
    )
    expect(top.dst.y).toBe(0)
    // A small image stays small inside the pad when enlarging is off
    const small = plan(200, 100, opts({ resize: 'fit', width: 1000, height: 1000 }, { fit: 'pad' }))
    expect(small.dst).toEqual({ x: 400, y: 450, w: 200, h: 100 })
  })

  it('uses a width override for "several widths"', () => {
    expect(size(plan(4000, 3000, opts({ resize: 'fit', width: 100, height: 100 }), 640))).toEqual([
      640, 480,
    ])
  })
})

describe('plan: crop and rotate', () => {
  it('crops by percent of each side', () => {
    const p = plan(1000, 800, opts({}, { cropLeft: 10, cropRight: 20, cropTop: 25 }))
    expect(p.crop).toEqual({ x: 100, y: 200, w: 700, h: 600 })
    expect(size(p)).toEqual([700, 600])
  })

  it('never crops away the whole image', () => {
    const p = plan(1000, 1000, opts({}, { cropLeft: 80, cropRight: 80 }))
    expect(p.crop.w).toBeGreaterThanOrEqual(1)
    expect(p.crop.x).toBe(800)
  })

  it('swaps width and height for quarter turns', () => {
    expect(size(plan(4000, 3000, opts({}, { rotate: 90 })))).toEqual([3000, 4000])
    expect(size(plan(4000, 3000, opts({}, { rotate: 180 })))).toEqual([4000, 3000])
    expect(size(plan(4000, 3000, opts({ resize: 'width', width: 300 }, { rotate: 270 })))).toEqual([
      300, 400,
    ])
  })
})

describe('helpers', () => {
  it('parses size lists', () => {
    expect(parseSizeList('1280, 320 640;640, abc, -5, 0')).toEqual([320, 640, 1280])
    expect(parseSizeList('')).toEqual([])
  })

  it('builds CSS filters', () => {
    expect(cssFilter(DEFAULT_IMAGE_ADVANCED)).toBe('none')
    expect(
      cssFilter({
        ...DEFAULT_IMAGE_ADVANCED,
        grayscale: true,
        brightness: 120,
        contrast: 90,
        saturation: 0,
        blur: 2,
      }),
    ).toBe('grayscale(1) brightness(120%) contrast(90%) saturate(0%) blur(2px)')
  })

  it('places watermarks', () => {
    const w = watermarkLayout(1000, 500, { ...DEFAULT_IMAGE_ADVANCED, watermarkSize: 10 })
    expect(w).toEqual({ x: 970, y: 470, fontPx: 50, align: 'right', baseline: 'bottom' })
    const c = watermarkLayout(1000, 500, { ...DEFAULT_IMAGE_ADVANCED, watermarkAnchor: 'center' })
    expect([c.x, c.y, c.align, c.baseline]).toEqual([500, 250, 'center', 'middle'])
  })

  it('names outputs with tokens and safe characters', () => {
    expect(outputName('IMG 1.HEIC', '{name}', { w: 10, h: 20, format: 'jpeg', n: 1 })).toBe(
      'IMG 1.jpg',
    )
    expect(
      outputName('a.png', '{name}-{w}x{h}-{n}', { w: 640, h: 480, format: 'webp', n: 3 }),
    ).toBe('a-640x480-3.webp')
    expect(outputName('a.png', 'x:{format}', { w: 1, h: 1, format: 'avif', n: 1 })).toBe(
      'x_avif.avif',
    )
    expect(outputName('.hidden', '', { w: 1, h: 1, format: 'png', n: 1 })).toBe('.hidden.png')
  })

  it('writes a valid ICO header', () => {
    const a = new Uint8Array([1, 2, 3])
    const b = new Uint8Array([4, 5])
    const ico = encodeIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ])
    const v = new DataView(ico.buffer)
    expect([v.getUint16(0, true), v.getUint16(2, true), v.getUint16(4, true)]).toEqual([0, 1, 2])
    expect([ico[6], ico[7]]).toEqual([16, 16])
    expect([ico[22], ico[23]]).toEqual([0, 0]) // 256 is stored as 0
    expect(v.getUint32(6 + 8, true)).toBe(3)
    expect(v.getUint32(6 + 12, true)).toBe(38)
    expect(v.getUint32(22 + 12, true)).toBe(41)
    expect(Array.from(ico.slice(38))).toEqual([1, 2, 3, 4, 5])
  })

  it('finds the best quality under a size limit', async () => {
    // Fake encoder: size grows with quality
    const enc = async (q: number) => ({ size: Math.round(q * 1000) })
    const r = await fitToSize(enc, 500)
    expect(r.fits).toBe(true)
    expect(r.result.size).toBeLessThanOrEqual(500)
    expect(r.result.size).toBeGreaterThan(440)
    expect((await fitToSize(enc, 2000)).quality).toBe(0.95)
    const tooSmall = await fitToSize(enc, 10)
    expect(tooSmall.fits).toBe(false)
    expect(tooSmall.result.size).toBe(50)
  })

  it('counts advanced settings that are on', () => {
    expect(countImageAdvanced(DEFAULT_IMAGE_ADVANCED)).toBe(0)
    expect(countImageAdvanced({ ...DEFAULT_IMAGE_ADVANCED, anchor: 'top', watermarkSize: 9 })).toBe(
      0,
    )
    expect(
      countImageAdvanced({
        ...DEFAULT_IMAGE_ADVANCED,
        rotate: 90,
        grayscale: true,
        watermarkText: '©',
        extraWidths: '640',
      }),
    ).toBe(4)
  })
})

describe('jpegWithoutOrientation', () => {
  /** A tiny JPEG header with one EXIF entry: orientation */
  function jpeg(orientation: number, littleEndian: boolean): Uint8Array {
    const tiff = littleEndian
      ? [
          0x49,
          0x49,
          0x2a,
          0,
          8,
          0,
          0,
          0,
          1,
          0,
          0x12,
          0x01,
          3,
          0,
          1,
          0,
          0,
          0,
          orientation,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
        ]
      : [
          0x4d,
          0x4d,
          0,
          0x2a,
          0,
          0,
          0,
          8,
          0,
          1,
          0x01,
          0x12,
          0,
          3,
          0,
          0,
          0,
          1,
          0,
          orientation,
          0,
          0,
          0,
          0,
          0,
          0,
        ]
    const app1 = [...'Exif'].map((c) => c.charCodeAt(0)).concat([0, 0], tiff)
    const len = app1.length + 2
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda, 0, 2])
  }
  const orientationOf = (b: Uint8Array, le: boolean) => {
    const at = 6 + 6 + 8 + 2 + 8
    return le ? b[at] | (b[at + 1] << 8) : (b[at] << 8) | b[at + 1]
  }

  it('sets orientation to 1 in either byte order', () => {
    for (const le of [true, false]) {
      const out = jpegWithoutOrientation(jpeg(6, le))
      expect(out).not.toBeNull()
      expect(orientationOf(out!, le)).toBe(1)
      // the original is left alone
      expect(orientationOf(jpeg(6, le), le)).toBe(6)
    }
  })

  it('returns null when there is nothing to change', () => {
    expect(jpegWithoutOrientation(jpeg(1, true))).toBeNull()
    expect(jpegWithoutOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
    expect(jpegWithoutOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull()
  })
})
