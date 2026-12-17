/**
 * Writes the rebuilt document as a .docx (Office Open XML) file. Sticks to
 * plain paragraphs, runs, tables, inline pictures, lists, and a header and
 * footer, which Word, Google Docs, LibreOffice and Pages all open the same way.
 */
import JSZip from 'jszip'
import type {
  Block,
  Border,
  Cell,
  DocModel,
  Inline,
  ListDef,
  PageImage,
  Paragraph,
  Run,
  Section,
  Table,
} from './model'

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'

const twip = (pt: number) => Math.round(pt * 20)
const emu = (pt: number) => Math.round(pt * 12700)

export function esc(s: string): string {
  return (
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      // XML can't hold control characters, so they're dropped
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  )
}

/** Relationships and pictures of one part (the body, header or footer) */
class Part {
  rels: string[] = []
  private nextId: number
  private media: Media
  constructor(media: Media, first = 1) {
    this.media = media
    this.nextId = first
  }
  add(type: string, target: string, external = false): string {
    const id = `rId${this.nextId++}`
    this.rels.push(
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`,
    )
    return id
  }
  private links = new Map<string, string>()
  link(url: string): string {
    let id = this.links.get(url)
    if (!id) {
      id = this.add('hyperlink', url, true)
      this.links.set(url, id)
    }
    return id
  }
  private pics = new Map<PageImage, string>()
  image(img: PageImage): string {
    let id = this.pics.get(img)
    if (!id) {
      id = this.add('image', `media/${this.media.file(img)}`)
      this.pics.set(img, id)
    }
    return id
  }
  xml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.rels.join('')}</Relationships>`
  }
}

/** Picture files, shared by every part, each saved once */
class Media {
  files = new Map<string, { name: string; data: Uint8Array }>()
  private byImage = new Map<PageImage, string>()
  drawingId = 1
  file(img: PageImage): string {
    const known = this.byImage.get(img)
    if (known) return known
    const ext = img.mime === 'image/png' ? 'png' : 'jpeg'
    const name = `image${this.files.size + 1}.${ext}`
    this.files.set(name, { name, data: img.data })
    this.byImage.set(img, name)
    return name
  }
}

function rPr(r: Run, bodyFont: string, bodySize: number): string {
  const p: string[] = []
  if (r.font && r.font !== bodyFont)
    p.push(
      `<w:rFonts w:ascii="${esc(r.font)}" w:hAnsi="${esc(r.font)}" w:cs="${esc(r.font)}" w:eastAsia="${esc(r.font)}"/>`,
    )
  if (r.bold) p.push('<w:b/><w:bCs/>')
  if (r.italic) p.push('<w:i/><w:iCs/>')
  if (r.strike) p.push('<w:strike/>')
  if (r.color && r.color !== '000000') p.push(`<w:color w:val="${r.color.toUpperCase()}"/>`)
  const sz = Math.max(2, Math.round(r.size * 2))
  if (sz !== Math.round(bodySize * 2)) p.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`)
  if (r.underline) p.push('<w:u w:val="single"/>')
  if (r.shade) p.push(`<w:shd w:val="clear" w:color="auto" w:fill="${r.shade.toUpperCase()}"/>`)
  if (r.vertAlign) p.push(`<w:vertAlign w:val="${r.vertAlign}"/>`)
  return p.length ? `<w:rPr>${p.join('')}</w:rPr>` : ''
}

function textRun(r: Run, doc: DocModel): string {
  // Tabs inside text become real tabs
  const parts = r.text.split('\t')
  const props = rPr(r, doc.bodyFont, doc.bodySize)
  return `<w:r>${props}${parts
    .map(
      (t, i) => (i > 0 ? '<w:tab/>' : '') + (t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : ''),
    )
    .join('')}</w:r>`
}

function imageRun(img: PageImage, w: number, h: number, part: Part, media: Media): string {
  const rid = part.image(img)
  const id = media.drawingId++
  const cx = emu(w)
  const cy = emu(h)
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

function inlinesXml(inlines: Inline[], doc: DocModel, part: Part, media: Media): string {
  const out: string[] = []
  let i = 0
  while (i < inlines.length) {
    const it = inlines[i]
    if (it.kind === 'text' && it.link) {
      // Neighbouring runs with the same link share one hyperlink
      const url = it.link
      const group: string[] = []
      while (i < inlines.length) {
        const x = inlines[i]
        if (x.kind !== 'text' || x.link !== url) break
        group.push(textRun(x, doc))
        i++
      }
      out.push(
        `<w:hyperlink r:id="${part.link(url)}" w:history="1">${group.join('')}</w:hyperlink>`,
      )
      continue
    }
    if (it.kind === 'text') out.push(textRun(it, doc))
    else if (it.kind === 'tab') out.push('<w:r><w:tab/></w:r>')
    else if (it.kind === 'break') out.push('<w:r><w:br/></w:r>')
    else if (it.kind === 'image') out.push(imageRun(it.image, it.w, it.h, part, media))
    else if (it.kind === 'field') {
      const props = rPr(it.run, doc.bodyFont, doc.bodySize)
      out.push(
        `<w:r>${props}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${props}<w:instrText xml:space="preserve"> ${it.field} </w:instrText></w:r><w:r>${props}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${props}<w:t>${esc(it.run.text)}</w:t></w:r><w:r>${props}<w:fldChar w:fldCharType="end"/></w:r>`,
      )
    }
    i++
  }
  return out.join('')
}

function pPr(p: Paragraph, extra = ''): string {
  const parts: string[] = []
  if (p.heading) parts.push(`<w:pStyle w:val="Heading${p.heading}"/>`)
  if (p.pageBreakBefore) parts.push('<w:pageBreakBefore/>')
  if (p.list)
    parts.push(
      `<w:numPr><w:ilvl w:val="${p.list.level}"/><w:numId w:val="${p.list.numId}"/></w:numPr>`,
    )
  if (p.borderBottom) {
    const b = p.borderBottom
    const sz = Math.min(96, Math.max(2, Math.round(b.width * 8)))
    const space = Math.min(31, Math.max(0, Math.round(b.space)))
    parts.push(
      `<w:pBdr><w:bottom w:val="single" w:sz="${sz}" w:space="${space}" w:color="${b.color.toUpperCase()}"/></w:pBdr>`,
    )
  }
  if (p.tabs?.length)
    parts.push(
      `<w:tabs>${p.tabs.map((t) => `<w:tab w:val="${t.align}" w:pos="${twip(t.pos)}"/>`).join('')}</w:tabs>`,
    )
  const line = p.lineMultiple
    ? ` w:line="${Math.round(p.lineMultiple * 240)}" w:lineRule="auto"`
    : ''
  parts.push(
    `<w:spacing w:before="${twip(p.spaceBefore)}" w:after="${twip(p.spaceAfter)}"${line}/>`,
  )
  if (!p.list && (p.indentLeft || p.firstLine || p.indentRight)) {
    const first =
      p.firstLine >= 0 ? `w:firstLine="${twip(p.firstLine)}"` : `w:hanging="${twip(-p.firstLine)}"`
    const left = p.firstLine < 0 ? p.indentLeft : p.indentLeft
    parts.push(`<w:ind w:left="${twip(left)}" w:right="${twip(p.indentRight)}" ${first}/>`)
  }
  if (p.align !== 'left') parts.push(`<w:jc w:val="${p.align}"/>`)
  return `<w:pPr>${parts.join('')}${extra}</w:pPr>`
}

function paragraphXml(p: Paragraph, doc: DocModel, part: Part, media: Media, extra = ''): string {
  return `<w:p>${pPr(p, extra)}${inlinesXml(p.inlines, doc, part, media)}</w:p>`
}

function borderXml(tag: string, b?: Border): string {
  if (!b) return `<w:${tag} w:val="nil"/>`
  const sz = Math.min(96, Math.max(2, Math.round(b.width * 8)))
  return `<w:${tag} w:val="single" w:sz="${sz}" w:space="0" w:color="${b.color.toUpperCase()}"/>`
}

function cellXml(c: Cell, width: number, doc: DocModel, part: Part, media: Media): string {
  const props = [
    `<w:tcW w:w="${twip(width)}" w:type="dxa"/>`,
    c.colSpan > 1 ? `<w:gridSpan w:val="${c.colSpan}"/>` : '',
    c.vMerge ? `<w:vMerge${c.vMerge === 'restart' ? ' w:val="restart"' : ''}/>` : '',
    `<w:tcBorders>${borderXml('top', c.borders.top)}${borderXml('left', c.borders.left)}${borderXml('bottom', c.borders.bottom)}${borderXml('right', c.borders.right)}</w:tcBorders>`,
    c.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.shade.toUpperCase()}"/>` : '',
    c.vAlign !== 'top' ? `<w:vAlign w:val="${c.vAlign}"/>` : '',
  ].join('')
  const blocks = c.vMerge === 'continue' || !c.blocks.length ? [{ ...emptyPara() }] : c.blocks
  return `<w:tc><w:tcPr>${props}</w:tcPr>${blocks.map((b) => paragraphXml(b, doc, part, media)).join('')}</w:tc>`
}

function emptyPara(): Paragraph {
  return {
    type: 'p',
    inlines: [],
    align: 'left',
    indentLeft: 0,
    indentRight: 0,
    firstLine: 0,
    spaceBefore: 0,
    spaceAfter: 0,
    lineMultiple: 0,
  }
}

function tableXml(t: Table, doc: DocModel, part: Part, media: Media): string {
  const total = t.colWidths.reduce((a, b) => a + b, 0)
  const grid = t.colWidths.map((w) => `<w:gridCol w:w="${twip(w)}"/>`).join('')
  const rows = t.rows
    .map((row) => {
      let col = 0
      const cells = row.cells
        .map((c) => {
          const w = t.colWidths.slice(col, col + c.colSpan).reduce((a, b) => a + b, 0)
          col += c.colSpan
          return cellXml(c, w, doc, part, media)
        })
        .join('')
      return `<w:tr><w:trPr><w:trHeight w:val="${twip(row.height)}" w:hRule="atLeast"/><w:cantSplit/></w:trPr>${cells}</w:tr>`
    })
    .join('')
  // A paragraph before the table carries the space above it
  const spacer =
    t.spaceBefore > 2
      ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${twip(Math.max(1, t.spaceBefore))}" w:lineRule="exact"/></w:pPr></w:p>`
      : ''
  return `${spacer}<w:tbl><w:tblPr><w:tblW w:w="${twip(total)}" w:type="dxa"/><w:tblInd w:w="${twip(t.indent)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="40" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
}

function blockXml(b: Block, doc: DocModel, part: Part, media: Media, extra = ''): string {
  return b.type === 'p' ? paragraphXml(b, doc, part, media, extra) : tableXml(b, doc, part, media)
}

function sectPr(s: Section, refs: string): string {
  const m = s.margins
  const orient = s.width > s.height ? ' w:orient="landscape"' : ''
  const cols = s.columns
    ? `<w:cols w:num="${s.columns.count}" w:space="${twip(s.columns.space)}"/>`
    : '<w:cols w:space="720"/>'
  return `<w:sectPr>${refs}<w:type w:val="${s.start === 'page' ? 'nextPage' : 'continuous'}"/><w:pgSz w:w="${twip(s.width)}" w:h="${twip(s.height)}"${orient}/><w:pgMar w:top="${twip(m.top)}" w:right="${twip(m.right)}" w:bottom="${twip(m.bottom)}" w:left="${twip(m.left)}" w:header="${twip(m.header)}" w:footer="${twip(m.footer)}" w:gutter="0"/>${cols}${s.titlePage ? '<w:titlePg/>' : ''}</w:sectPr>`
}

function numberingXml(lists: ListDef[]): string {
  const abstracts = lists
    .map((l) => {
      const lvls = Array.from({ length: 9 }, (_, i) => {
        const lv = l.levels[i] ?? l.levels[l.levels.length - 1]
        const left = l.levels[i] ? lv.left : lv.left + 18 * (i - l.levels.length + 1)
        const text = lv.kind === 'bullet' ? lv.prefix : `${lv.prefix}%${i + 1}${lv.suffix}`
        const font =
          lv.kind === 'bullet' && /[●○■□▪•◦]/.test(lv.prefix)
            ? '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>'
            : ''
        return `<w:lvl w:ilvl="${i}"><w:start w:val="${lv.start}"/><w:numFmt w:val="${lv.kind}"/><w:lvlText w:val="${esc(text)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${twip(left)}" w:hanging="${twip(lv.hanging)}"/></w:pPr>${font}</w:lvl>`
      }).join('')
      return `<w:abstractNum w:abstractNumId="${l.numId}"><w:multiLevelType w:val="hybridMultilevel"/>${lvls}</w:abstractNum>`
    })
    .join('')
  const nums = lists
    .map((l) => `<w:num w:numId="${l.numId}"><w:abstractNumId w:val="${l.numId}"/></w:num>`)
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering ${W_NS}>${abstracts}${nums}</w:numbering>`
}

function stylesXml(doc: DocModel): string {
  const f = esc(doc.bodyFont)
  const sz = Math.round(doc.bodySize * 2)
  const heading = (n: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:eastAsia="${f}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[1, 2, 3].map(heading).join('')}<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/></w:style></w:styles>`
}

function fontTableXml(doc: DocModel): string {
  const fonts = new Set<string>([doc.bodyFont])
  const visit = (inl: Inline[]) =>
    inl.forEach((i) => i.kind === 'text' && i.font && fonts.add(i.font))
  const visitBlocks = (blocks: Block[]) =>
    blocks.forEach((b) =>
      b.type === 'p'
        ? visit(b.inlines)
        : b.rows.forEach((r) => r.cells.forEach((c) => visitBlocks(c.blocks))),
    )
  doc.sections.forEach((s) => visitBlocks(s.blocks))
  visitBlocks(doc.header)
  visitBlocks(doc.footer)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:fonts ${W_NS}>${[...fonts].map((f) => `<w:font w:name="${esc(f)}"/>`).join('')}</w:fonts>`
}

/** Build the .docx file */
export async function writeDocx(doc: DocModel): Promise<Uint8Array> {
  const zip = new JSZip()
  const media = new Media()
  const body = new Part(media, 10)

  // Header and footer parts
  let refs = ''
  const hf: { name: string; xml: string; part: Part }[] = []
  for (const [kind, paras] of [
    ['header', doc.header],
    ['footer', doc.footer],
  ] as const) {
    if (!paras.length) continue
    const part = new Part(media)
    const tag = kind === 'header' ? 'hdr' : 'ftr'
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${tag} ${W_NS}>${paras.map((p) => paragraphXml(p, doc, part, media)).join('')}</w:${tag}>`
    const name = `${kind}1.xml`
    const id = body.add(kind, name)
    refs += `<w:${kind}Reference w:type="default" r:id="${id}"/>`
    hf.push({ name, xml, part })
  }
  // An empty header and footer for a title page
  if (doc.sections[0]?.titlePage && hf.length) {
    for (const kind of ['header', 'footer'] as const) {
      const tag = kind === 'header' ? 'hdr' : 'ftr'
      const name = `${kind}2.xml`
      const id = body.add(kind, name)
      refs += `<w:${kind}Reference w:type="first" r:id="${id}"/>`
      hf.push({
        name,
        xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${tag} ${W_NS}><w:p/></w:${tag}>`,
        part: new Part(media),
      })
    }
  }

  // Body: each section ends with its settings in the last paragraph
  const parts: string[] = []
  doc.sections.forEach((s, si) => {
    const last = si === doc.sections.length - 1
    const blocks = s.blocks.length ? s.blocks : [emptyPara()]
    blocks.forEach((b, bi) => {
      const end = bi === blocks.length - 1 && !last
      if (end && b.type === 'p') parts.push(blockXml(b, doc, body, media, sectPr(s, refs)))
      else {
        parts.push(blockXml(b, doc, body, media))
        if (end)
          parts.push(
            `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sectPr(s, refs)}</w:pPr></w:p>`,
          )
      }
    })
  })
  const lastSection = doc.sections.at(-1)
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W_NS}><w:body>${parts.join('')}${lastSection ? sectPr(lastSection, refs) : ''}</w:body></w:document>`

  body.add('styles', 'styles.xml')
  body.add('settings', 'settings.xml')
  body.add('fontTable', 'fontTable.xml')
  if (doc.lists.length) body.add('numbering', 'numbering.xml')

  const types = new Set<string>()
  for (const f of media.files.values()) types.add(f.name.split('.').pop()!)
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.has('png') ? '<Default Extension="png" ContentType="image/png"/>' : ''}${types.has('jpeg') ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>${doc.lists.length ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : ''}${hf
      .map(
        (h) =>
          `<Override PartName="/word/${h.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${h.name.startsWith('header') ? 'header' : 'footer'}+xml"/>`,
      )
      .join(
        '',
      )}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
  )
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title)}</dc:title><dc:creator>Boxy</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
  )
  zip.file(
    'docProps/app.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Boxy</Application></Properties>`,
  )
  zip.file('word/document.xml', docXml)
  zip.file('word/styles.xml', stylesXml(doc))
  zip.file(
    'word/settings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings ${W_NS}><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  )
  zip.file('word/fontTable.xml', fontTableXml(doc))
  if (doc.lists.length) zip.file('word/numbering.xml', numberingXml(doc.lists))
  zip.file('word/_rels/document.xml.rels', body.xml())
  for (const h of hf) {
    zip.file(`word/${h.name}`, h.xml)
    if (h.part.rels.length) zip.file(`word/_rels/${h.name}.rels`, h.part.xml())
  }
  for (const f of media.files.values()) zip.file(`word/media/${f.name}`, f.data)
  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
}
