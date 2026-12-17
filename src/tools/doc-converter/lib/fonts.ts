/**
 * Fonts for DOCX to PDF. A PDF only looks right if LibreOffice has the fonts
 * the document uses, so this finds out which fonts those are, which ones the
 * converter already has (or has a same-size stand-in for), and gets the rest
 * from the file itself, the person's computer, font files they add, or the
 * free Google Fonts collection.
 */
import JSZip from 'jszip'
import { isWoff, isWoff2, woffToSfnt } from './woff'

export interface DocFont {
  name: string
  /** The document carries the font inside it */
  embedded: boolean
}

function attr(xml: string, re: RegExp): string[] {
  const out: string[] = []
  for (const m of xml.matchAll(re)) if (m[1]) out.push(decodeXml(m[1]))
  return out
}

function decodeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/**
 * The fonts a .docx or .odt uses, or null for other files (like .doc), whose
 * fonts can't be listed without opening them in LibreOffice.
 */
export async function readDocumentFonts(bytes: Uint8Array): Promise<DocFont[] | null> {
  try {
    return await listFonts(await JSZip.loadAsync(bytes))
  } catch {
    // Not a ZIP, damaged, or a part too big to read: LibreOffice will still try
    return null
  }
}

/** The most text read from one part of a document; more is refused (a ZIP bomb) */
const MAX_PART_CHARS = 32 * 1024 * 1024

/** JSZip's streaming reader (in JSZip, missing from its types) */
interface PartStream {
  on(event: 'data', fn: (chunk: string) => void): PartStream
  on(event: 'error', fn: (e: Error) => void): PartStream
  on(event: 'end', fn: () => void): PartStream
  pause(): PartStream
  resume(): PartStream
}

/** Read a part of the ZIP as text, giving up once it's too big */
function readPart(zip: JSZip, name: string): Promise<string> {
  const file = zip.file(name)
  if (!file) return Promise.resolve('')
  return new Promise((resolve, reject) => {
    const chunks: string[] = []
    let size = 0
    const stream = (
      file as unknown as { internalStream(type: 'string'): PartStream }
    ).internalStream('string')
    stream
      .on('data', (chunk: string) => {
        size += chunk.length
        if (size > MAX_PART_CHARS) {
          stream.pause()
          reject(new Error(`${name} is too big`))
        } else chunks.push(chunk)
      })
      .on('error', reject)
      .on('end', () => resolve(chunks.join('')))
      .resume()
  })
}

// These patterns use [^<>] rather than [^>], and the font table is split
// rather than matched lazily, so text with no closing > or tag takes linear time.
async function listFonts(zip: JSZip): Promise<DocFont[] | null> {
  const read = (name: string) => readPart(zip, name)

  // OpenDocument (.odt)
  if (zip.file('content.xml')) {
    const xml = (await read('content.xml')) + (await read('styles.xml'))
    const embedded = new Set(
      Object.keys(zip.files)
        .filter((n) => n.startsWith('Fonts/'))
        .map((n) => n.toLowerCase()),
    )
    const names = attr(xml, /<style:font-face\b[^<>]*svg:font-family="([^"]+)"/g).map((n) =>
      n.replace(/^['"]|['"]$/g, ''),
    )
    const embeddedFamilies = attr(xml, /<svg:font-face-uri\b[^<>]*xlink:href="Fonts\/([^"]+)"/g)
    return unique(names).map((name) => ({
      name,
      embedded:
        embedded.size > 0 &&
        embeddedFamilies.some((f) =>
          f.toLowerCase().startsWith(name.toLowerCase().replace(/\s/g, '')),
        ),
    }))
  }

  if (!zip.file('word/document.xml')) return null
  const parts = Object.keys(zip.files).filter((n) =>
    /^word\/(document|styles|numbering|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(n),
  )
  const xml = (await Promise.all(parts.map(read))).join('\n')
  const theme = await read('word/theme/theme1.xml')
  const major = theme.match(/<a:majorFont>\s*<a:latin typeface="([^"]*)"/)?.[1] ?? ''
  const minor = theme.match(/<a:minorFont>\s*<a:latin typeface="([^"]*)"/)?.[1] ?? ''

  const used: string[] = []
  for (const tag of xml.matchAll(/<w:rFonts\b([^<>]*)>/g)) {
    const a = tag[1]
    for (const key of ['ascii', 'hAnsi']) {
      const direct = a.match(new RegExp(`w:${key}="([^"]+)"`))?.[1]
      if (direct) used.push(decodeXml(direct))
      const themed = a.match(new RegExp(`w:${key}Theme="([^"]+)"`))?.[1]
      if (themed) used.push(themed.startsWith('major') ? major : minor)
    }
  }
  // Without any fonts set, Word uses the theme's body font
  if (!used.length && minor) used.push(minor)

  const table = await read('word/fontTable.xml')
  const embedded = new Set<string>()
  for (const part of table.split(/<w:font\b/).slice(1)) {
    const name = /^[^<>]*?\sw:name="([^"]+)"/.exec(part)?.[1]
    const body = part.split('</w:font>')[0]
    if (name && /<w:embed(Regular|Bold|Italic|BoldItalic)\b/.test(body))
      embedded.add(decodeXml(name))
  }

  return unique(used).map((name) => ({ name, embedded: embedded.has(name) }))
}

function unique(names: string[]): string[] {
  const seen = new Map<string, string>()
  for (const n of names) {
    const t = n.trim()
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t)
  }
  return [...seen.values()]
}

// ---- What the converter already has ----

/** Font families inside the LibreOffice download */
const BUILT_IN = [
  'Liberation Sans',
  'Liberation Serif',
  'Liberation Mono',
  'Liberation Sans Narrow',
  'Carlito',
  'Caladea',
  'DejaVu Sans',
  'DejaVu Serif',
  'DejaVu Sans Mono',
  'DejaVu Sans Condensed',
  'DejaVu Serif Condensed',
  'Noto Sans',
  'Noto Serif',
  'Linux Libertine G',
  'Linux Biolinum G',
  'Gentium Basic',
  'Gentium Book Basic',
  'Rubik',
  'Amiri',
  'Alef',
  'David CLM',
  'David Libre',
  'Frank Ruehl CLM',
  'Frank Ruhl Hofshi',
  'Miriam CLM',
  'Miriam Libre',
  'Miriam Mono CLM',
  'Nachlieli CLM',
  'Noto Sans Arabic',
  'Noto Kufi Arabic',
  'Noto Naskh Arabic',
  'Noto Sans Hebrew',
  'Noto Serif Hebrew',
  'Noto Sans Armenian',
  'Noto Serif Armenian',
  'Noto Sans Georgian',
  'Noto Serif Georgian',
  'Noto Sans Lao',
  'Noto Serif Lao',
  'Noto Sans Lisu',
  'Reem Kufi',
  'Scheherazade',
  'OpenSymbol',
].map((n) => n.toLowerCase())

/**
 * Fonts with a free twin that has exactly the same letter widths, so text
 * breaks into lines and pages just as it does with the real font.
 */
const SAME_SIZE: Record<string, { family: string; download?: string }> = {
  arial: { family: 'Liberation Sans' },
  helvetica: { family: 'Liberation Sans' },
  'arial narrow': { family: 'Liberation Sans Narrow' },
  'times new roman': { family: 'Liberation Serif' },
  times: { family: 'Liberation Serif' },
  'courier new': { family: 'Liberation Mono' },
  courier: { family: 'Liberation Mono' },
  calibri: { family: 'Carlito' },
  cambria: { family: 'Caladea' },
  georgia: { family: 'Gelasio', download: 'gelasio' },
}

const SYMBOLS = ['symbol', 'wingdings', 'wingdings 2', 'wingdings 3', 'webdings', 'zapf dingbats']

export type FontSource =
  | { kind: 'embedded' }
  | { kind: 'builtin' }
  | { kind: 'symbols' }
  | { kind: 'same-size'; family: string }
  | { kind: 'computer' }
  | { kind: 'added' }
  | { kind: 'free' }
  | { kind: 'missing' }

export interface FontPlan {
  name: string
  source: FontSource
}

/** Where each font will come from, before anything is fetched */
export function planFont(
  font: DocFont,
  have: { computer: Set<string>; added: Set<string>; free: Set<string> },
): FontSource {
  const key = font.name.toLowerCase()
  if (font.embedded) return { kind: 'embedded' }
  if (have.added.has(key)) return { kind: 'added' }
  if (have.computer.has(key)) return { kind: 'computer' }
  if (BUILT_IN.includes(key)) return { kind: 'builtin' }
  if (SYMBOLS.includes(key)) return { kind: 'symbols' }
  const twin = SAME_SIZE[key]
  if (twin && (!twin.download || have.free.has(twin.download)))
    return { kind: 'same-size', family: twin.family }
  if (have.free.has(fontsourceId(font.name))) return { kind: 'free' }
  return { kind: 'missing' }
}

/** Free fonts to try downloading for this font: its own, or a same-size twin */
export function freeCandidates(name: string): string[] {
  const key = name.toLowerCase()
  if (BUILT_IN.includes(key) || SYMBOLS.includes(key)) return []
  const twin = SAME_SIZE[key]
  if (twin) return twin.download ? [twin.download] : []
  return [fontsourceId(name)]
}

/** "Open Sans" → "open-sans", the name Fontsource publishes it under */
export function fontsourceId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

// ---- Reading font files ----

/** Plain TrueType/OpenType bytes from a .ttf, .otf, .ttc or .woff file */
export async function toSfnt(data: Uint8Array): Promise<Uint8Array | null> {
  if (isWoff(data)) return woffToSfnt(data)
  if (isWoff2(data)) return null
  const tag = String.fromCharCode(...data.subarray(0, 4))
  if (
    tag === 'true' ||
    tag === 'OTTO' ||
    tag === 'ttcf' ||
    (data[0] === 0 && data[1] === 1 && data[2] === 0 && data[3] === 0)
  )
    return data
  return null
}

/** The family names in a font file's name table (e.g. "Calibri") */
export function fontFamilies(data: Uint8Array): string[] {
  try {
    return readFamilies(data)
  } catch {
    // A damaged font: treated as one with no names, so it's reported, not dropped silently
    return []
  }
}

function readFamilies(data: Uint8Array): string[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const offsets: number[] = []
  if (String.fromCharCode(...data.subarray(0, 4)) === 'ttcf') {
    const n = view.getUint32(8)
    for (let i = 0; i < Math.min(n, 64); i++) offsets.push(view.getUint32(12 + i * 4))
  } else offsets.push(0)
  const names = new Set<string>()
  for (const base of offsets) {
    const numTables = view.getUint16(base + 4)
    for (let i = 0; i < numTables; i++) {
      const rec = base + 12 + i * 16
      if (view.getUint32(rec) !== 0x6e616d65) continue // 'name'
      const at = view.getUint32(rec + 8)
      const count = view.getUint16(at + 2)
      const strings = at + view.getUint16(at + 4)
      for (let j = 0; j < count; j++) {
        const r = at + 6 + j * 12
        const platform = view.getUint16(r)
        const nameId = view.getUint16(r + 6)
        if (nameId !== 1 && nameId !== 16) continue
        const len = view.getUint16(r + 8)
        const off = strings + view.getUint16(r + 10)
        let s = ''
        if (platform === 0 || platform === 3) {
          for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(view.getUint16(off + k))
        } else if (platform === 1) {
          for (let k = 0; k < len; k++) s += String.fromCharCode(data[off + k])
        }
        if (s.trim()) names.add(s.trim())
      }
    }
  }
  return [...names]
}

// ---- Free fonts from Fontsource (Google Fonts, served by jsDelivr) ----

const FONTSOURCE = 'https://cdn.jsdelivr.net/npm/@fontsource'
const FONT_CACHE = 'boxy-fonts'

async function cachedFetch(url: string): Promise<Response | null> {
  try {
    const cache = 'caches' in window ? await caches.open(FONT_CACHE) : null
    const hit = await cache?.match(url)
    if (hit) return hit
    const res = await fetch(url, { mode: 'cors' })
    if (!res.ok) return null
    await cache?.put(url, res.clone())
    return res
  } catch {
    return null
  }
}

export interface FontFile {
  filename: string
  data: Uint8Array
}

/**
 * Download a free font's regular, bold, italic and bold italic, as
 * TrueType. Returns nothing if Fontsource doesn't have it. Only the font's
 * name is sent; the document stays on this device.
 */
export async function fetchFreeFont(id: string): Promise<FontFile[]> {
  const metaRes = await cachedFetch(`${FONTSOURCE}/${id}@5/metadata.json`)
  if (!metaRes) return []
  let meta: { weights?: number[]; styles?: string[]; subsets?: string[] }
  try {
    meta = await metaRes.json()
  } catch {
    return []
  }
  const weights = meta.weights ?? [400]
  const pick = (w: number) => weights.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a))
  const styles = (meta.styles ?? ['normal']).filter((s) => s === 'normal' || s === 'italic')
  const subsets = (meta.subsets ?? ['latin']).filter((s) => s === 'latin' || s === 'latin-ext')
  const wanted = new Set([pick(400), pick(700)])
  const jobs: Promise<FontFile | null>[] = []
  for (const w of wanted)
    for (const style of styles)
      for (const subset of subsets) {
        const name = `${id}-${subset}-${w}-${style}`
        jobs.push(
          (async () => {
            const res = await cachedFetch(`${FONTSOURCE}/${id}@5/files/${name}.woff`)
            if (!res) return null
            const sfnt = await toSfnt(new Uint8Array(await res.arrayBuffer())).catch(() => null)
            return sfnt ? { filename: `${name}.ttf`, data: sfnt } : null
          })(),
        )
      }
  return (await Promise.all(jobs)).filter((f): f is FontFile => f !== null)
}

// ---- Fonts on this computer (Chrome and Edge on desktop) ----

interface LocalFontData {
  family: string
  postscriptName: string
  blob(): Promise<Blob>
}

export function canUseComputerFonts(): boolean {
  return typeof (window as { queryLocalFonts?: unknown }).queryLocalFonts === 'function'
}

/** Ask for, or check, permission to read the fonts installed on this computer */
export async function computerFontsAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({ name: 'local-fonts' as PermissionName })
    return status.state === 'granted'
  } catch {
    return false
  }
}

/**
 * The installed fonts in these families. The first call shows the browser's
 * permission prompt, so it must come from a click.
 */
export async function computerFonts(
  families: string[],
): Promise<{ files: FontFile[]; found: Set<string> }> {
  const want = new Set(families.map((f) => f.toLowerCase()))
  const query = (window as unknown as { queryLocalFonts: () => Promise<LocalFontData[]> })
    .queryLocalFonts
  const all = await query()
  const files: FontFile[] = []
  const found = new Set<string>()
  for (const f of all) {
    const key = f.family.toLowerCase()
    if (!want.has(key)) continue
    const data = new Uint8Array(await (await f.blob()).arrayBuffer())
    files.push({ filename: `local-${f.postscriptName.replace(/[^\w-]/g, '_')}.ttf`, data })
    found.add(key)
  }
  return { files, found }
}

/** The names on the permission prompt list only installed families, so this lists them too */
export async function computerFamilies(): Promise<Set<string>> {
  const query = (window as unknown as { queryLocalFonts: () => Promise<LocalFontData[]> })
    .queryLocalFonts
  const all = await query()
  return new Set(all.map((f) => f.family.toLowerCase()))
}
