export type CaseMode = 'keep' | 'lower' | 'upper' | 'title'
export type ExtensionMode = 'keep' | 'lower' | 'upper' | 'set' | 'remove'
export type DateSource = 'modified' | 'today'
export type DateFormat = 'YYYY-MM-DD' | 'YYYYMMDD' | 'DD-MM-YYYY'
export type SortOrder = 'added' | 'name' | 'modified'

export interface RenameOptions {
  /** Tokens: {name} {n} {date} {ext}. Default "{name}". */
  pattern: string
  find: string
  replace: string
  useRegex: boolean
  matchCase: boolean
  caseMode: CaseMode
  numberStart: number
  numberStep: number
  /** Minimum digits for {n}, e.g. 3 -> 001 */
  numberPad: number
  dateSource: DateSource
  dateFormat: DateFormat
  extensionMode: ExtensionMode
  newExtension: string
  sort: SortOrder
}

export const DEFAULT_OPTIONS: RenameOptions = {
  pattern: '{name}',
  find: '',
  replace: '',
  useRegex: false,
  matchCase: false,
  caseMode: 'keep',
  numberStart: 1,
  numberStep: 1,
  numberPad: 2,
  dateSource: 'modified',
  dateFormat: 'YYYY-MM-DD',
  extensionMode: 'keep',
  newExtension: '',
  sort: 'added',
}

export interface FileInfo {
  name: string
  lastModified: number
}

export type Issue = 'duplicate' | 'empty' | 'too-long'

export interface RenameRow {
  /** Index in the input list */
  index: number
  original: string
  next: string
  changed: boolean
  issues: Issue[]
}

export interface RenameResult {
  rows: RenameRow[]
  /** Set when the find pattern is an invalid regular expression */
  regexError?: string
  /** True when every row can be saved */
  ok: boolean
}

/** "photo.final.JPG" -> ["photo.final", "JPG"]; ".gitignore" -> [".gitignore", ""] */
export function splitName(filename: string): [base: string, ext: string] {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0) return [filename, '']
  return [filename.slice(0, dot), filename.slice(dot + 1)]
}

function pad(n: number, width: number): string {
  const sign = n < 0 ? '-' : ''
  return sign + String(Math.abs(n)).padStart(width, '0')
}

export function formatDate(d: Date, format: DateFormat): string {
  const y = String(d.getFullYear())
  const m = pad(d.getMonth() + 1, 2)
  const day = pad(d.getDate(), 2)
  switch (format) {
    case 'YYYYMMDD':
      return `${y}${m}${day}`
    case 'DD-MM-YYYY':
      return `${day}-${m}-${y}`
    default:
      return `${y}-${m}-${day}`
  }
}

function applyCase(s: string, mode: CaseMode): string {
  switch (mode) {
    case 'lower':
      return s.toLowerCase()
    case 'upper':
      return s.toUpperCase()
    case 'title':
      return s
        .toLowerCase()
        .replace(/(^|[\s_\-.(])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase())
    default:
      return s
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Characters Windows, macOS and Linux can't all store in a file name
// oxlint-disable-next-line no-control-regex
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f]/g
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** Make a name safe to save on any OS. */
export function sanitize(filename: string): string {
  let out = filename
    .replace(ILLEGAL, '_')
    .replace(/[. ]+$/, '')
    .trim()
  const [base, ext] = splitName(out)
  if (RESERVED.test(base)) out = `${base}_${ext ? `.${ext}` : ''}`
  return out
}

function buildMatcher(options: RenameOptions): { re?: RegExp; error?: string } {
  if (!options.find) return {}
  const flags = options.matchCase ? 'g' : 'gi'
  try {
    return { re: new RegExp(options.useRegex ? options.find : escapeRegExp(options.find), flags) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Invalid regular expression' }
  }
}

/** The order files are numbered in. Returns input indexes. */
export function sortOrder(files: FileInfo[], sort: SortOrder): number[] {
  const idx = files.map((_, i) => i)
  if (sort === 'name') {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    idx.sort((a, b) => collator.compare(files[a].name, files[b].name))
  } else if (sort === 'modified') {
    idx.sort((a, b) => files[a].lastModified - files[b].lastModified || a - b)
  }
  return idx
}

export function computeRenames(
  files: FileInfo[],
  options: RenameOptions,
  today: Date = new Date(),
): RenameResult {
  const { re, error } = buildMatcher(options)
  const order = sortOrder(files, options.sort)
  const digits = Math.max(1, Math.min(10, Math.floor(options.numberPad) || 1))
  const pattern = options.pattern.trim() === '' ? '{name}' : options.pattern

  const rows: RenameRow[] = order.map((fileIndex, position) => {
    const file = files[fileIndex]
    const [base, ext] = splitName(file.name)

    let name = re ? base.replace(re, options.replace) : base
    const n = options.numberStart + position * options.numberStep
    const date = formatDate(
      options.dateSource === 'today' ? today : new Date(file.lastModified),
      options.dateFormat,
    )

    name = pattern.replace(/\{(name|n|date|ext)\}/gi, (_, token: string) => {
      switch (token.toLowerCase()) {
        case 'name':
          return name
        case 'n':
          return pad(n, digits)
        case 'date':
          return date
        default:
          return ext
      }
    })
    name = applyCase(name, options.caseMode)

    let newExt = ext
    switch (options.extensionMode) {
      case 'lower':
        newExt = ext.toLowerCase()
        break
      case 'upper':
        newExt = ext.toUpperCase()
        break
      case 'set':
        newExt = options.newExtension.trim().replace(/^\.+/, '')
        break
      case 'remove':
        newExt = ''
        break
    }

    const next = sanitize(newExt ? `${name}.${newExt}` : name)
    return { index: fileIndex, original: file.name, next, changed: next !== file.name, issues: [] }
  })

  // Flag clashes the way Windows and macOS see them: case-insensitively
  const counts = new Map<string, number>()
  for (const r of rows)
    counts.set(r.next.toLowerCase(), (counts.get(r.next.toLowerCase()) ?? 0) + 1)
  for (const r of rows) {
    // A blank name, or only an extension left (".jpg") when the original had a name
    if (r.next === '' || (r.next.startsWith('.') && !r.original.startsWith('.')))
      r.issues.push('empty')
    if ((counts.get(r.next.toLowerCase()) ?? 0) > 1) r.issues.push('duplicate')
    if (new TextEncoder().encode(r.next).length > 255) r.issues.push('too-long')
  }

  return { rows, regexError: error, ok: !error && rows.every((r) => r.issues.length === 0) }
}

/**
 * Plan in-place renames so that swaps (a -> b, b -> a) don't overwrite each other.
 * Returns steps to run in order; a temporary name is used only where needed.
 */
export function planMoves(
  renames: { from: string; to: string }[],
  tempName: (i: number) => string,
): { from: string; to: string }[] {
  const moving = renames.filter((r) => r.from !== r.to)
  const sources = new Set(moving.map((r) => r.from.toLowerCase()))
  const direct: { from: string; to: string }[] = []
  const viaTemp: { from: string; to: string; temp: string }[] = []

  moving.forEach((r, i) => {
    const caseOnly = r.from.toLowerCase() === r.to.toLowerCase()
    // A target that is another file's current name, or a case-only change on a
    // case-insensitive disk, must go through a temporary name
    if (caseOnly || sources.has(r.to.toLowerCase())) viaTemp.push({ ...r, temp: tempName(i) })
    else direct.push(r)
  })

  return [
    ...viaTemp.map((r) => ({ from: r.from, to: r.temp })),
    ...direct,
    ...viaTemp.map((r) => ({ from: r.temp, to: r.to })),
  ]
}
