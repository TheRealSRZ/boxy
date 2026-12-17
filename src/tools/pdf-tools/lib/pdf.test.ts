import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { addImagePage, DEFAULT_IMAGES_OPTIONS, layoutPage, type ImagesOptions } from './images'
import { DEFAULT_MERGE_OPTIONS, mergePdfs, MergeError, type MergeSource } from './merge'
import {
  baseName,
  fillPattern,
  formatPages,
  pad,
  pagesOrAll,
  parsePages,
  safeFileName,
} from '../../../lib/pages'
import {
  DEFAULT_DOC_INFO,
  fitPage,
  openPdf,
  PAPER,
  PdfPasswordError,
  shownSize,
} from '../../../lib/pdfDoc'
import { DEFAULT_SPLIT_OPTIONS, planSplit, splitPdf, type SplitOptions } from './split'
import { DEFAULT_TO_IMAGES_OPTIONS, imageName, pageScale } from './toImages'

/** A PDF whose pages each say their number, at the given sizes */
async function makePdf(
  sizes: [number, number][],
  extra?: (doc: PDFDocument) => void,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  sizes.forEach(([w, h], i) =>
    doc.addPage([w, h]).drawText(`Page ${i + 1}`, { x: 10, y: 10, size: 12, font }),
  )
  extra?.(doc)
  return doc.save()
}

const pages = (n: number) =>
  makePdf(Array.from({ length: n }, () => [200, 300] as [number, number]))

describe('parsePages', () => {
  const groups = (t: string, n = 10) => {
    const r = parsePages(t, n)
    return r.ok ? r.groups.map((g) => [g.label, g.pages.map((p) => p + 1)]) : r.error
  }

  it('reads pages, ranges, open ends and words', () => {
    expect(groups('1-3, 5; 8-')).toEqual([
      ['1-3', [1, 2, 3]],
      ['5', [5]],
      ['8-10', [8, 9, 10]],
    ])
    expect(groups('-2, 9-end, last')).toEqual([
      ['1-2', [1, 2]],
      ['9-10', [9, 10]],
      ['10', [10]],
    ])
    expect(groups('odd', 5)).toEqual([['odd', [1, 3, 5]]])
    expect(groups('even', 5)).toEqual([['even', [2, 4]]])
    expect(groups('all', 3)).toEqual([['1-3', [1, 2, 3]]])
    expect(groups('3–1', 3)).toEqual([['3-1', [3, 2, 1]]])
    expect(groups(' , ')).toEqual([])
  })

  it('says what is wrong', () => {
    expect(groups('12')).toBe("Page 12 doesn't exist: this PDF has 10 pages.")
    expect(groups('0')).toBe('Pages start at 1.')
    expect(groups('2-x')).toBe('"x" isn\'t a page number.')
    expect(groups('even', 1)).toBe('This PDF has no even pages.')
  })

  it('treats empty as every page', () => {
    expect(pagesOrAll('', 3)).toEqual([0, 1, 2])
    expect(pagesOrAll('2', 3)).toEqual([1])
    expect(pagesOrAll('4', 3)).toMatch(/doesn't exist/)
  })
})

describe('names', () => {
  it('formats page lists', () => {
    expect(formatPages([0, 1, 2, 4, 7, 8])).toBe('1-3, 5, 8-9')
    expect(formatPages([3, 2])).toBe('4, 3')
    expect(formatPages([])).toBe('')
  })

  it('fills patterns and cleans names', () => {
    expect(fillPattern('{name}-{page}-{x}', { name: 'a', page: '01' })).toBe('a-01-{x}')
    expect(safeFileName('a/b:c?.pdf ')).toBe('a-b-c-.pdf')
    expect(safeFileName(' ... ')).toBe('file')
    expect(baseName('report.final.pdf')).toBe('report.final')
    expect(pad(7, 120)).toBe('007')
  })
})

describe('openPdf', () => {
  it('opens PDFs with a password and says when one is needed or wrong', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.encrypt({ userPassword: 'secret', ownerPassword: 'owner' })
    const locked = await doc.save()
    await expect(openPdf(locked)).rejects.toMatchObject({ wrong: false })
    await expect(openPdf(locked, 'nope')).rejects.toMatchObject({ wrong: true })
    await expect(openPdf(locked, 'nope')).rejects.toBeInstanceOf(PdfPasswordError)
    expect((await openPdf(locked, 'secret')).getPageCount()).toBe(1)
  })

  it('opens PDFs that only limit editing without asking', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.encrypt({ userPassword: '', ownerPassword: 'owner' })
    expect((await openPdf(await doc.save())).getPageCount()).toBe(1)
  })

  it('rejects files that are not PDFs', async () => {
    await expect(openPdf(new TextEncoder().encode('hello'))).rejects.toThrow(/isn't a PDF/)
  })
})

describe('mergePdfs', () => {
  const source = (name: string, bytes: Uint8Array, over: Partial<MergeSource> = {}) => ({
    name,
    bytes,
    pages: '',
    rotate: 0 as const,
    ...over,
  })

  it('joins files in order with picked pages and turns', async () => {
    const a = await pages(3)
    const b = await pages(2)
    const { bytes, pageCount } = await mergePdfs(
      [source('a.pdf', a, { pages: '3, 1' }), source('b.pdf', b, { rotate: 90 })],
      DEFAULT_MERGE_OPTIONS,
    )
    expect(pageCount).toBe(4)
    const out = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([0, 0, 90, 90])
    expect(out.getProducer()).toBe('Boxy (pdf-lib)')
  })

  it('adds blank pages so each file starts on a right-hand page', async () => {
    const { pageCount } = await mergePdfs(
      [source('a', await pages(3)), source('b', await pages(1)), source('c', await pages(2))],
      { ...DEFAULT_MERGE_OPTIONS, blankPages: 'odd' },
    )
    // 3 + blank, 1 + blank, 2
    expect(pageCount).toBe(8)
  })

  it('adds a bookmark per file and the details', async () => {
    const { bytes } = await mergePdfs(
      [source('First.pdf', await pages(2)), source('Second.pdf', await pages(1))],
      {
        ...DEFAULT_MERGE_OPTIONS,
        bookmarks: true,
        info: { ...DEFAULT_DOC_INFO, title: 'Joined', author: 'Sam' },
      },
    )
    const out = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(out.getTitle()).toBe('Joined')
    expect(out.getAuthor()).toBe('Sam')
    expect(out.catalog.get(PDFName.of('Outlines'))).toBeDefined()
  })

  it('protects the result with a password', async () => {
    const { bytes } = await mergePdfs([source('a.pdf', await pages(2))], {
      ...DEFAULT_MERGE_OPTIONS,
      info: { ...DEFAULT_DOC_INFO, password: 'pw' },
    })
    await expect(openPdf(bytes)).rejects.toBeInstanceOf(PdfPasswordError)
    expect((await openPdf(bytes, 'pw')).getPageCount()).toBe(2)
  })

  it('fits every page to A4, landscape pages on landscape sheets', async () => {
    const a = await makePdf([
      [200, 300],
      [800, 400],
    ])
    const { bytes } = await mergePdfs([source('a', a)], {
      ...DEFAULT_MERGE_OPTIONS,
      pageSize: 'a4',
    })
    const out = await PDFDocument.load(bytes)
    const [p1, p2] = out.getPages().map(shownSize)
    expect(p1.width).toBeCloseTo(PAPER.a4.width)
    expect(p1.height).toBeCloseTo(PAPER.a4.height)
    expect(p2.width).toBeCloseTo(PAPER.a4.height)
    expect(p2.height).toBeCloseTo(PAPER.a4.width)
  })

  it('names the file that failed', async () => {
    const bad = mergePdfs(
      [source('good.pdf', await pages(1)), source('notes.pdf', new Uint8Array([1, 2, 3]))],
      DEFAULT_MERGE_OPTIONS,
    )
    await expect(bad).rejects.toBeInstanceOf(MergeError)
    await expect(bad).rejects.toMatchObject({ file: 'notes.pdf' })
    await expect(
      mergePdfs([source('a.pdf', await pages(2), { pages: '5' })], DEFAULT_MERGE_OPTIONS),
    ).rejects.toThrow(/Page 5 doesn't exist/)
  })
})

describe('fitPage', () => {
  it('keeps a turned page upright on the sheet', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 200])
    page.setRotation({ type: 'degrees', angle: 90 } as never)
    fitPage(page, PAPER.a4.width, PAPER.a4.height)
    // Shown as 200 x 300 (portrait), so it goes on a portrait A4
    const shown = shownSize(page)
    expect(shown.width).toBeCloseTo(PAPER.a4.width)
    expect(shown.height).toBeCloseTo(PAPER.a4.height)
  })
})

describe('planSplit', () => {
  const plan = (
    o: Partial<SplitOptions>,
    count = 6,
    marks = [] as { title: string; page: number }[],
  ) => {
    const r = planSplit({ ...DEFAULT_SPLIT_OPTIONS, ...o }, 'Report.pdf', count, marks)
    return r.ok ? r.parts.map((p) => `${p.name}:${p.pages.map((i) => i + 1).join(',')}`) : r.error
  }

  it('splits every page, every n pages and by ranges', () => {
    expect(plan({ mode: 'each' }, 3)).toEqual([
      'Report-1.pdf:1',
      'Report-2.pdf:2',
      'Report-3.pdf:3',
    ])
    expect(plan({ mode: 'every', every: 4 })).toEqual([
      'Report-1-4.pdf:1,2,3,4',
      'Report-5-6.pdf:5,6',
    ])
    expect(plan({ mode: 'ranges', ranges: '1-2, 5', leftovers: true })).toEqual([
      'Report-1-2.pdf:1,2',
      'Report-5.pdf:5',
      'Report-rest.pdf:3,4,6',
    ])
    expect(plan({ mode: 'ranges', ranges: '' })).toMatch(/Type the page ranges/)
  })

  it('keeps or removes picked pages', () => {
    expect(plan({ mode: 'pick', pick: '2, 4-5' })).toEqual(['Report-2,4-5.pdf:2,4,5'])
    expect(plan({ mode: 'pick', pick: '2, 4-5', pickAction: 'remove' })).toEqual([
      'Report-1,3,6.pdf:1,3,6',
    ])
    expect(plan({ mode: 'pick', pick: '1-6', pickAction: 'remove' })).toMatch(/removes every page/)
    expect(plan({ mode: 'pick', pick: '' })).toBe('Pick at least one page.')
  })

  it('splits at bookmarks, with the pages before the first one', () => {
    const marks = [
      { title: 'Intro', page: 1 },
      { title: 'Results', page: 3 },
      { title: 'Dup', page: 3 },
    ]
    expect(plan({ mode: 'bookmarks' }, 6, marks)).toEqual([
      'Report-start.pdf:1',
      'Report-Intro.pdf:2,3',
      'Report-Results.pdf:4,5,6',
    ])
    expect(plan({ mode: 'bookmarks' }, 6)).toMatch(/no bookmarks/)
  })

  it('fills name patterns and makes clashing names unique', () => {
    expect(plan({ mode: 'every', every: 3, namePattern: 'part {n} of {name}' })).toEqual([
      'part 1 of Report.pdf:1,2,3',
      'part 2 of Report.pdf:4,5,6',
    ])
    expect(plan({ mode: 'each', namePattern: 'same' }, 2)).toEqual(['same.pdf:1', 'same (2).pdf:2'])
  })

  it('saves the planned parts', async () => {
    const src = await makePdf(
      [
        [200, 300],
        [200, 300],
        [200, 300],
      ],
      (d) => d.setTitle('Original'),
    )
    const r = planSplit({ ...DEFAULT_SPLIT_OPTIONS, mode: 'ranges', ranges: '3, 1-2' }, 'a.pdf', 3)
    if (!r.ok) throw new Error(r.error)
    const files = await splitPdf(src, undefined, r.parts, DEFAULT_SPLIT_OPTIONS)
    expect(files.map((f) => [f.name, f.pages])).toEqual([
      ['a-3.pdf', 1],
      ['a-1-2.pdf', 2],
    ])
    const second = await PDFDocument.load(files[1].bytes, { updateMetadata: false })
    expect(second.getPageCount()).toBe(2)
    expect(second.getTitle()).toBe('Original')
  })
})

describe('images to PDF', () => {
  const o = (over: Partial<ImagesOptions> = {}): ImagesOptions => ({
    ...DEFAULT_IMAGES_OPTIONS,
    ...over,
  })

  it('makes the page the size of the picture', () => {
    const l = layoutPage(400, 200, o({ pageSize: 'image', margin: 'none' }))
    expect([l.width, l.height]).toEqual([300, 150])
    expect(l.image).toEqual({ x: 0, y: 0, width: 300, height: 150 })
  })

  it('fits pictures on paper, turning the page for wide ones', () => {
    const l = layoutPage(400, 200, o({ pageSize: 'a4', margin: 'none' }))
    expect(l.width).toBeCloseTo(PAPER.a4.height)
    expect(l.image.width).toBeCloseTo(PAPER.a4.height)
    expect(l.image.height).toBeCloseTo(PAPER.a4.height / 2)
    expect(l.image.y).toBeCloseTo((PAPER.a4.width - PAPER.a4.height / 2) / 2)
    expect(l.clip).toBeNull()
    const portrait = layoutPage(400, 200, o({ pageSize: 'a4', orientation: 'portrait' }))
    expect(portrait.width).toBeCloseTo(PAPER.a4.width)
  })

  it('fills the page and cuts off the edges with cover', () => {
    const l = layoutPage(100, 100, o({ pageSize: 'letter', margin: 'none', fit: 'cover' }))
    expect(l.image.width).toBe(792)
    expect(l.image.x).toBe((612 - 792) / 2)
    expect(l.clip).toEqual({ x: 0, y: 0, width: 612, height: 792 })
  })

  it('keeps margins smaller than the page', () => {
    const l = layoutPage(
      10,
      10,
      o({ pageSize: 'custom', customWidth: 20, customHeight: 20, margin: 'large' }),
    )
    expect(l.image.width).toBeGreaterThan(0)
  })

  const JPG =
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAACAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqD/9k='
  const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAE0lEQVR4nGNkYPjfwAAFTAxIAAAiNwGD1MjCogAAAABJRU5ErkJggg=='
  const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

  it('puts JPG and PNG pictures on pages, upright', async () => {
    const doc = await PDFDocument.create()
    const opts = o({ pageSize: 'image', margin: 'none' })
    await addImagePage(doc, { bytes: bytes(JPG), type: 'jpg', orientation: 1 }, opts)
    // Turned a quarter: the 4 x 2 picture shows as 2 x 4
    await addImagePage(doc, { bytes: bytes(JPG), type: 'jpg', orientation: 6 }, opts)
    await addImagePage(
      doc,
      { bytes: bytes(PNG), type: 'png', orientation: 1 },
      {
        ...opts,
        background: '#ff0000',
      },
    )
    const sizes = doc.getPages().map((p) => [p.getWidth(), p.getHeight()])
    expect(sizes).toEqual([
      [3, 1.5],
      [1.5, 3],
      [2.25, 1.5],
    ])
  })
})

describe('PDF to images', () => {
  it('works out the image size, capped to what browsers can draw', () => {
    expect(pageScale(612, 792, { sizeMode: 'dpi', dpi: 144, width: 0 })).toMatchObject({
      width: 1224,
      height: 1584,
      capped: false,
    })
    expect(pageScale(612, 792, { sizeMode: 'width', dpi: 0, width: 1000 }).width).toBe(1000)
    const huge = pageScale(2000, 2000, { sizeMode: 'dpi', dpi: 1200, width: 0 })
    expect(huge.capped).toBe(true)
    expect(huge.width * huge.height).toBeLessThanOrEqual(16_777_216)
  })

  it('names images by page, padded so they sort', () => {
    const p = DEFAULT_TO_IMAGES_OPTIONS.namePattern
    expect(imageName(p, 'Scan.pdf', 3, 12, 'jpeg')).toBe('Scan-03.jpg')
    expect(imageName('{page} of {pages}', 'a.pdf', 1, 2, 'png')).toBe('1 of 2.png')
  })
})
