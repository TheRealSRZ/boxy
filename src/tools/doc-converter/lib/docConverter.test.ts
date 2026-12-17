import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { fontFamilies, freeCandidates, planFont, readDocumentFonts, toSfnt } from './fonts'
import { buildDocument, DEFAULT_LAYOUT, listMarker } from './pdf-to-docx/layout'
import { splitRun } from './pdf-to-docx/extract'
import { parseFontName } from './pdf-to-docx/fontNames'
import type { PageData, Rule, TextRun } from './pdf-to-docx/model'
import { findTables } from './pdf-to-docx/tables'
import { writeDocx } from './pdf-to-docx/writeDocx'
import { countToDocxAdvanced, DEFAULT_TO_DOCX, docxName } from './toDocx'
import { DEFAULT_TO_PDF, filterData, pageRange, pdfName } from './toPdf'
import { isWoff } from './woff'

// ---- Helpers ----

/** A font file with only a name table, enough for fontFamilies */
function fakeFont(family: string): Uint8Array {
  const name = new Uint8Array(family.length * 2)
  for (let i = 0; i < family.length; i++) name[i * 2 + 1] = family.charCodeAt(i)
  const table = new Uint8Array(6 + 12 + name.length)
  const t = new DataView(table.buffer)
  t.setUint16(2, 1) // one record
  t.setUint16(4, 18) // strings start
  t.setUint16(6, 3) // Windows
  t.setUint16(8, 1)
  t.setUint16(10, 0x409)
  t.setUint16(12, 1) // family name
  t.setUint16(14, name.length)
  t.setUint16(16, 0)
  table.set(name, 18)
  const font = new Uint8Array(12 + 16 + table.length)
  const f = new DataView(font.buffer)
  f.setUint32(0, 0x00010000)
  f.setUint16(4, 1)
  f.setUint32(12, 0x6e616d65) // 'name'
  f.setUint32(20, 28)
  f.setUint32(24, table.length)
  font.set(table, 28)
  return font
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Wrap a one-table font as WOFF 1.0, compressed */
async function toWoff(sfnt: Uint8Array): Promise<Uint8Array> {
  const s = new DataView(sfnt.buffer)
  const offset = s.getUint32(20)
  const length = s.getUint32(24)
  const table = sfnt.subarray(offset, offset + length)
  const squeezed = await deflate(table)
  // WOFF keeps a table as it is when compressing doesn't make it smaller
  const packed = squeezed.length < length ? squeezed : table
  const out = new Uint8Array(44 + 20 + packed.length)
  const o = new DataView(out.buffer)
  o.setUint32(0, 0x774f4646) // wOFF
  o.setUint32(4, 0x00010000)
  o.setUint32(8, out.length)
  o.setUint16(12, 1)
  o.setUint32(44, s.getUint32(12))
  o.setUint32(48, 64)
  o.setUint32(52, packed.length)
  o.setUint32(56, length)
  out.set(packed, 64)
  return out
}

function run(text: string, x: number, y: number, extra: Partial<TextRun> = {}): TextRun {
  const size = extra.size ?? 11
  return {
    text,
    x,
    y,
    w: text.length * size * 0.5,
    size,
    font: { family: 'Arial', bold: false, italic: false, mono: false, serif: false },
    color: '000000',
    ...extra,
  }
}

function page(index: number, runs: TextRun[], rules: Rule[] = []): PageData {
  return {
    index,
    width: 612,
    height: 792,
    runs,
    rules,
    boxes: [],
    images: [],
    links: [],
    drawings: [],
  }
}

function hRule(x0: number, x1: number, y: number): Rule {
  return { x0, x1, y0: y, y1: y, dir: 'h', width: 0.75, color: '000000' }
}
function vRule(x: number, y0: number, y1: number): Rule {
  return { x0: x, x1: x, y0, y1, dir: 'v', width: 0.75, color: '000000' }
}

// ---- DOCX to PDF ----

describe('Word to PDF settings', () => {
  it('turns page lists into LibreOffice ranges', () => {
    expect(pageRange('')).toBe('')
    expect(pageRange('1-3, 5, 8-')).toBe('1-3;5;8-')
    expect(pageRange('2 to end')).toBe('2-')
    expect(pageRange('5-2')).toEqual({ error: expect.stringContaining('backwards') })
    expect(pageRange('abc')).toEqual({ error: expect.stringContaining("isn't a page") })
  })

  it('builds the export settings', () => {
    const json = filterData({ ...DEFAULT_TO_PDF, archive: 'pdfa2', watermark: ' DRAFT ' })
    expect(typeof json).toBe('string')
    const d = JSON.parse(json as string)
    expect(d.SelectPdfVersion.value).toBe('2')
    expect(d.ExportFormFields.value).toBe('false')
    expect(d.Watermark.value).toBe('DRAFT')
    expect(filterData({ ...DEFAULT_TO_PDF, pages: 'x' })).toHaveProperty('error')
  })

  it('names the PDF after the document', () => {
    expect(pdfName('Report (final).docx')).toBe('Report (final).pdf')
    expect(pdfName('notes.odt')).toBe('notes.pdf')
  })
})

describe('fonts', () => {
  it('lists the fonts a .docx uses, theme fonts and embedded ones included', async () => {
    const zip = new JSZip()
    zip.file(
      'word/document.xml',
      '<w:document><w:r><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/></w:rPr></w:r><w:r><w:rPr><w:rFonts w:ascii="Lobster"/></w:rPr></w:r></w:document>',
    )
    zip.file(
      'word/styles.xml',
      '<w:styles><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/></w:rPr></w:rPrDefault><w:style><w:rPr><w:rFonts w:asciiTheme="majorHAnsi"/></w:rPr></w:style></w:styles>',
    )
    zip.file(
      'word/theme/theme1.xml',
      '<a:theme><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:theme>',
    )
    zip.file(
      'word/fontTable.xml',
      '<w:fonts><w:font w:name="Lobster"><w:embedRegular r:id="rId1"/></w:font></w:fonts>',
    )
    const fonts = await readDocumentFonts(await zip.generateAsync({ type: 'uint8array' }))
    const names = fonts?.map((f) => f.name) ?? []
    expect(names).toEqual(expect.arrayContaining(['Georgia', 'Calibri', 'Calibri Light']))
    expect(fonts?.find((f) => f.name === 'Lobster')?.embedded).toBe(true)
  })

  it("can't list fonts of files that aren't zips", async () => {
    expect(await readDocumentFonts(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toBeNull()
  })

  it('plans where each font comes from', () => {
    const none = { computer: new Set<string>(), added: new Set<string>(), free: new Set<string>() }
    const plan = (name: string, have = none) => planFont({ name, embedded: false }, have)
    expect(plan('Calibri')).toEqual({ kind: 'same-size', family: 'Carlito' })
    expect(plan('Arial')).toEqual({ kind: 'same-size', family: 'Liberation Sans' })
    expect(plan('Aptos').kind).toBe('missing')
    expect(plan('Roboto', { ...none, free: new Set(['roboto']) }).kind).toBe('free')
    expect(plan('Aptos', { ...none, added: new Set(['aptos']) }).kind).toBe('added')
    expect(freeCandidates('Open Sans')).toEqual(['open-sans'])
    expect(freeCandidates('Arial')).toEqual([])
  })

  it('reads family names and unpacks WOFF', async () => {
    const font = fakeFont('Test Sans')
    expect(fontFamilies(font)).toEqual(['Test Sans'])
    const woff = await toWoff(font)
    expect(isWoff(woff)).toBe(true)
    const back = await toSfnt(woff)
    expect(back && fontFamilies(back)).toEqual(['Test Sans'])
    expect(await toSfnt(new Uint8Array([1, 2, 3, 4]))).toBeNull()
  })
})

// ---- PDF to DOCX ----

describe('PDF font names', () => {
  it('turns PostScript names into family and style', () => {
    expect(parseFontName('ABCDEF+ArialMT')).toMatchObject({ family: 'Arial', bold: false })
    expect(parseFontName('TimesNewRomanPS-BoldItalicMT')).toMatchObject({
      family: 'Times New Roman',
      bold: true,
      italic: true,
    })
    expect(parseFontName('Carlito-Bold')).toMatchObject({ family: 'Calibri', bold: true })
    expect(parseFontName('NimbusRomNo9L-Medi')).toMatchObject({ bold: true })
    expect(parseFontName('OpenSans-SemiBold')).toMatchObject({ family: 'Open Sans', bold: true })
  })
})

describe('list markers', () => {
  it('finds bullets and numbers', () => {
    expect(listMarker('• First')).toMatchObject({ kind: 'bullet' })
    expect(listMarker('3. Third')).toMatchObject({ kind: 'decimal', value: 3 })
    expect(listMarker('(b) Second')).toMatchObject({ value: 2 })
    expect(listMarker('iv) Four')).toMatchObject({ value: 4 })
    expect(listMarker('2026 was a good year')).toBeNull()
  })
})

describe('splitting joined text', () => {
  it('splits where the colour changes', () => {
    const r = run('red and black', 100, 200, { w: 65 })
    const glyph = (u: string, i: number) => ({ u, x0: 100 + i * 5, x1: 105 + i * 5 })
    const spans = [
      {
        x0: 100,
        x1: 115,
        y: 200,
        color: 'cc0000',
        invisible: false,
        glyphs: [...'red'].map(glyph),
      },
      {
        x0: 120,
        x1: 165,
        y: 200,
        color: '000000',
        invisible: false,
        glyphs: [...'and', ...'black'].map((u, i) => glyph(u, i < 3 ? i + 4 : i + 5)),
      },
    ]
    const parts = splitRun(r, spans, [])
    expect(parts.map((p) => [p.text, p.color])).toEqual([
      ['red ', 'cc0000'],
      ['and black', '000000'],
    ])
  })
})

describe('tables', () => {
  it('finds a ruled 2×2 table', () => {
    const rules = [
      hRule(100, 300, 100),
      hRule(100, 300, 120),
      hRule(100, 300, 140),
      vRule(100, 100, 140),
      vRule(200, 100, 140),
      vRule(300, 100, 140),
    ]
    const grids = findTables(rules, [], 612 * 792)
    expect(grids).toHaveLength(1)
    expect(grids[0].xs).toHaveLength(3)
    expect(grids[0].ys).toHaveLength(3)
    expect(grids[0].cells).toHaveLength(4)
  })
})

describe('rebuilding the document', () => {
  const body = (i: number, y: number) =>
    run(`This is line ${i} of a paragraph that goes on for a while`, 72, y)

  it('makes paragraphs, a heading and a page-number footer', async () => {
    const pages = [0, 1].map((p) =>
      page(p, [
        run(p === 0 ? 'Big title' : 'Next part', 72, 90, { size: 22 }),
        body(1, 120),
        body(2, 133),
        body(3, 146),
        run(`Page ${p + 1} of 2`, 280, 760, { size: 9 }),
      ]),
    )
    const doc = buildDocument(pages, DEFAULT_LAYOUT, 'Test')
    const blocks = doc.sections.flatMap((s) => s.blocks)
    const heading = blocks.find((b) => b.type === 'p' && b.heading === 1)
    expect(heading).toBeTruthy()
    const fields = doc.footer.flatMap((p) =>
      p.inlines.flatMap((i) => (i.kind === 'field' ? [i.field] : [])),
    )
    expect(fields).toEqual(['PAGE', 'NUMPAGES'])

    const zip = await JSZip.loadAsync(await writeDocx(doc))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('Heading1')
    expect(xml).toContain('This is line 1 of a paragraph')
    expect(zip.file('word/footer1.xml')).toBeTruthy()
    expect(zip.file('[Content_Types].xml')).toBeTruthy()
  })

  it('turns a rule under a title into a paragraph border', () => {
    const doc = buildDocument(
      [page(0, [run('Report title', 72, 90, { size: 20 }), body(1, 130)], [hRule(72, 540, 98)])],
      DEFAULT_LAYOUT,
    )
    const title = doc.sections[0].blocks[0]
    expect(title.type === 'p' && title.borderBottom).toBeTruthy()
  })
})

describe('PDF to Word settings', () => {
  it('counts changed Advanced settings and names the file', () => {
    expect(countToDocxAdvanced(DEFAULT_TO_DOCX)).toBe(0)
    expect(countToDocxAdvanced({ ...DEFAULT_TO_DOCX, tables: false, pages: '1-2' })).toBe(2)
    expect(docxName('scan:01.pdf')).toBe('scan-01.docx')
  })
})

// ---- Hostile files, from the security audit ----

describe('hostile documents', () => {
  it('lists fonts in linear time when tags never close', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', '<w:rFonts w:ascii="a"'.repeat(40_000))
    zip.file('word/fontTable.xml', '<w:font w:name="a">'.repeat(40_000))
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    const start = performance.now()
    await readDocumentFonts(bytes)
    // Was seconds per MB before the fix, growing with the square of the size
    expect(performance.now() - start).toBeLessThan(1500)
  })

  it('still finds embedded fonts in the font table', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', '<w:rFonts w:ascii="Foo"/><w:rFonts w:ascii="Bar"/>')
    zip.file(
      'word/fontTable.xml',
      '<w:fonts><w:font w:name="Foo"><w:embedRegular r:id="1"/></w:font><w:font w:name="Bar"></w:font></w:fonts>',
    )
    const fonts = await readDocumentFonts(await zip.generateAsync({ type: 'uint8array' }))
    expect(fonts).toEqual([
      { name: 'Foo', embedded: true },
      { name: 'Bar', embedded: false },
    ])
  })

  it('gives up on a part that unpacks too big (a ZIP bomb)', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', ' '.repeat(40 * 1024 * 1024))
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    expect(bytes.length).toBeLessThan(200_000)
    expect(await readDocumentFonts(bytes)).toBeNull()
  })

  it('refuses a WOFF table that unpacks bigger than it says', async () => {
    const { deflateSync } = await import('node:zlib')
    const packed = deflateSync(new Uint8Array(4 * 1024 * 1024))
    const woff = new Uint8Array(64 + packed.length)
    const view = new DataView(woff.buffer)
    woff.set([0x77, 0x4f, 0x46, 0x46]) // wOFF
    view.setUint32(4, 0x00010000)
    view.setUint16(12, 1)
    view.setUint32(44, 0x676c7966) // glyf
    view.setUint32(48, 64)
    view.setUint32(52, packed.length)
    view.setUint32(56, packed.length + 10)
    woff.set(packed, 64)
    await expect(toSfnt(woff)).rejects.toThrow()
  })

  it("doesn't throw on a damaged font file", () => {
    expect(fontFamilies(new TextEncoder().encode('true'))).toEqual([])
  })

  it('names PDFs safely for a ZIP', () => {
    const name = pdfName('..\\..\\evil.docx')
    expect(name).toMatch(/\.pdf$/)
    expect(name).not.toMatch(/[\\/]/)
  })
})
