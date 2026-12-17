/** Hostile inputs and tampered storage, from the security audit */
import { PDFDocument } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { svgSize, MAX_SVG_SIDE } from './imageDecode'
import { isGenuine, sha256Hex } from './packedFiles'
import { MAX_PAGES } from './pages'
import { openPdf, PdfReadError } from './pdfDoc'
import { matchShape } from './presets'

/** A tiny PDF whose page tree lists one page over and over: 10 levels of 10 = 10 million pages */
function pageBomb(levels = 7): Uint8Array {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>']
  for (let d = 0; d < levels; d++)
    objs.push(
      `<< /Type /Pages /Kids [${Array(10)
        .fill(`${3 + d} 0 R`)
        .join(' ')}] /Count ${10 ** (levels - d)} >>`,
    )
  objs.push('<< /Type /Page /MediaBox [0 0 612 792] >>')
  let out = '%PDF-1.7\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

describe('PDFs claiming millions of pages', () => {
  it('are refused instead of freezing the tab', async () => {
    const bytes = pageBomb()
    expect(bytes.length).toBeLessThan(2000)
    await expect(openPdf(bytes)).rejects.toThrow(PdfReadError)
    await expect(openPdf(bytes)).rejects.toThrow(/too many/i)
  })

  it('still open normal PDFs up to the limit', async () => {
    const doc = await PDFDocument.create()
    for (let i = 0; i < 3; i++) doc.addPage()
    expect((await openPdf(await doc.save())).getPageCount()).toBe(3)
    expect(MAX_PAGES).toBeGreaterThanOrEqual(1000)
  })
})

describe('SVG size', () => {
  it('scales a huge declared size down', () => {
    const s = svgSize('<svg width="1000000" height="500000"></svg>')
    expect(s).toEqual({ width: MAX_SVG_SIDE, height: MAX_SVG_SIDE / 2 })
    expect(svgSize('<svg viewBox="0 0 1e9 1e9"></svg>').width).toBe(MAX_SVG_SIDE)
  })

  it('keeps ordinary sizes', () => {
    expect(svgSize('<svg width="24" height="12"></svg>')).toEqual({ width: 24, height: 12 })
  })

  it('reads text with no closing > in linear time', () => {
    const start = performance.now()
    svgSize('<svg'.repeat(250_000))
    // Was about 85 s per MB before the fix
    expect(performance.now() - start).toBeLessThan(1000)
  })
})

describe('Packed WebAssembly files', () => {
  const bytes = new TextEncoder().encode('ffmpeg core')
  const root = import.meta.env.BASE_URL
  const url = `${root}ffmpeg/1.0/ffmpeg-core.js.gz`

  it('pass when their hash matches the build', async () => {
    const hashes = { 'ffmpeg/1.0/ffmpeg-core.js': ['00', await sha256Hex(bytes)] }
    expect(await isGenuine(url, bytes, hashes, false)).toBe(true)
  })

  it('fail when changed, unknown or outside the site', async () => {
    const hashes = { 'ffmpeg/1.0/ffmpeg-core.js': [await sha256Hex(bytes)] }
    const evil = new TextEncoder().encode('steal()')
    expect(await isGenuine(url, evil, hashes, false)).toBe(false)
    expect(await isGenuine(`${root}ffmpeg/1.0/other.js.gz`, bytes, hashes, false)).toBe(false)
    expect(await isGenuine('/other/ffmpeg/1.0/ffmpeg-core.js.gz', bytes, hashes, false)).toBe(false)
  })
})

describe('Saved presets', () => {
  const defaults = { fps: 30, format: 'mp4', mute: false, crop: { w: 1, h: 1 }, list: [1] }

  it('drop values of the wrong kind', () => {
    const saved = {
      fps: '30,movie=/etc/passwd',
      format: 5,
      mute: 'yes',
      crop: 'big',
      list: { length: 1e9 },
    }
    expect(matchShape(defaults, saved)).toEqual(defaults)
    expect(matchShape(defaults, { fps: Infinity }).fps).toBe(30)
  })

  it('keep good values and fill in missing ones', () => {
    const out = matchShape(defaults, { fps: 24, crop: { w: 2 }, extra: 'x' })
    expect(out).toEqual({ ...defaults, fps: 24, crop: { w: 2, h: 1 }, extra: 'x' })
  })

  it("can't change any object's prototype", () => {
    const out = matchShape(defaults, JSON.parse('{"__proto__": {"polluted": true}}'))
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
    expect(Object.hasOwn(out, '__proto__')).toBe(false)
  })
})
