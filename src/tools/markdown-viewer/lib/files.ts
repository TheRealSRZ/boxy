/** Opening Markdown files and the images and other documents they point to. */

export const MARKDOWN_EXT = [
  '.md',
  '.markdown',
  '.mdown',
  '.mkd',
  '.mkdn',
  '.mdwn',
  '.mdtxt',
  '.txt',
]
export const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.ico']
export const ACCEPT = [...MARKDOWN_EXT, ...IMAGE_EXT].join(',')

/** Bigger than any real document, small enough to render without hanging the tab */
export const MAX_TEXT_BYTES = 10 * 1024 * 1024
export const MAX_DOCS = 2000
export const MAX_ASSETS = 5000

/** Folders skipped when a whole folder is opened */
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', 'bower_components', '.venv'])

export interface Doc {
  /** Path inside what was opened, with / separators, like docs/setup.md */
  path: string
  name: string
  file?: File
  /** Text as it is now (after edits), once read */
  text?: string
  /** Text as it was opened, to tell whether it changed */
  original?: string
  /** The file used Windows line endings (CRLF), kept when saving */
  crlf?: boolean
}

export interface Library {
  docs: Doc[]
  /** Lower-cased path → image or other file a document can point to */
  assets: Map<string, File>
}

export const emptyLibrary = (): Library => ({ docs: [], assets: new Map() })

const ext = (name: string) => {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i).toLowerCase()
}

export const isMarkdown = (name: string) => MARKDOWN_EXT.includes(ext(name))
export const isImage = (name: string) => IMAGE_EXT.includes(ext(name))

/** A file's path inside a chosen folder, or just its name */
export function filePath(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath
  return (rel || file.name).replace(/\\/g, '/')
}

function skipped(path: string): boolean {
  const parts = path.split('/')
  return parts.slice(0, -1).some((p) => SKIP_DIRS.has(p) || (p.startsWith('.') && p.length > 1))
}

export interface AddResult {
  library: Library
  /** The document to show first */
  first?: string
  added: number
  ignored: number
  tooMany: boolean
}

/** Add files (or a folder's files) to what's open. READMEs come first. */
export function addFiles(library: Library, files: File[]): AddResult {
  const docs = [...library.docs]
  const assets = new Map(library.assets)
  const known = new Set(docs.map((d) => d.path.toLowerCase()))
  let added = 0
  let ignored = 0
  let tooMany = false
  const newDocs: Doc[] = []
  for (const file of files) {
    const path = filePath(file)
    if (skipped(path)) {
      ignored++
      continue
    }
    if (isMarkdown(file.name)) {
      if (docs.length + newDocs.length >= MAX_DOCS) {
        tooMany = true
        continue
      }
      const key = path.toLowerCase()
      if (known.has(key)) {
        // Opening the same file again replaces it
        const i = docs.findIndex((d) => d.path.toLowerCase() === key)
        docs[i] = { path, name: file.name, file }
      } else {
        newDocs.push({ path, name: file.name, file })
        known.add(key)
      }
      added++
    } else if (assets.size < MAX_ASSETS) {
      assets.set(path.toLowerCase(), file)
    } else tooMany = true
  }
  newDocs.sort((a, b) => docOrder(a.path) - docOrder(b.path) || a.path.localeCompare(b.path))
  const all = [...docs, ...newDocs]
  const first =
    newDocs[0]?.path ?? (added > 0 ? files.map(filePath).find((p) => isMarkdown(p)) : undefined)
  return { library: { docs: all, assets }, first, added, ignored, tooMany }
}

/** README at the top of the folder first, then shallower files */
function docOrder(path: string): number {
  const depth = path.split('/').length
  const readme = /(^|\/)readme\.[^/]+$/i.test(path) ? 0 : 1
  return depth * 2 + readme
}

/**
 * Read text the way Notepad saves it: UTF-8 (with or without a BOM) or
 * UTF-16 with a BOM.
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder('utf-8').decode(bytes)
}

export class TooBigError extends Error {}

export async function readDoc(doc: Doc): Promise<Doc> {
  if (doc.text !== undefined || !doc.file) return doc
  if (doc.file.size > MAX_TEXT_BYTES) throw new TooBigError(doc.name)
  const raw = decodeText(new Uint8Array(await doc.file.arrayBuffer()))
  const crlf = raw.includes('\r\n')
  const text = raw.replace(/\r\n?/g, '\n')
  return { ...doc, text, original: text, crlf }
}

/** The text to save, with the line endings the file had */
export function textToSave(doc: Doc): string {
  const text = doc.text ?? ''
  return doc.crlf ? text.replace(/\n/g, '\r\n') : text
}

export const isEdited = (doc: Doc) => doc.text !== undefined && doc.text !== doc.original

/** Folder part of a path: docs/a/b.md → docs/a */
const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/**
 * Resolve a link or image address written in a document to a path inside
 * what was opened. A leading / means the top of the opened folder, as on GitHub.
 * Returns undefined for web addresses.
 */
export function resolvePath(from: string, target: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) return undefined
  let clean = target.split(/[?#]/, 1)[0]
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // Keep it as written
  }
  if (!clean) return undefined
  const root = from.includes('/') ? from.split('/', 1)[0] : ''
  const start = clean.startsWith('/') ? root : dirOf(from)
  const parts = start ? start.split('/') : []
  for (const part of clean.replace(/^\/+/, '').split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1).toLowerCase()

/**
 * Find a file a document points to. Paths are matched without caring about
 * capitals (as on Windows). If only files, not a folder, were opened, a file
 * with the same name is used when there is exactly one.
 */
export function findAsset(library: Library, from: string, target: string): File | undefined {
  const path = resolvePath(from, target)
  if (path === undefined) return undefined
  const exact = library.assets.get(path.toLowerCase())
  if (exact) return exact
  const name = baseName(path)
  let found: File | undefined
  for (const [key, file] of library.assets) {
    if (baseName(key) !== name) continue
    if (found) return undefined
    found = file
  }
  return found
}

export function findDoc(library: Library, from: string, target: string): Doc | undefined {
  const path = resolvePath(from, target)
  if (path === undefined) return undefined
  const key = path.toLowerCase()
  const exact = library.docs.find((d) => d.path.toLowerCase() === key)
  if (exact) return exact
  const name = baseName(path)
  const same = library.docs.filter((d) => baseName(d.path) === name)
  return same.length === 1 ? same[0] : undefined
}

/** Words and minutes to read, for the header */
export function textStats(text: string): { words: number; minutes: number } {
  const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
  return { words, minutes: Math.max(1, Math.round(words / 230)) }
}
