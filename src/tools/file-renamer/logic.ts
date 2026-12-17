import { formatBytes } from '../../lib/format'

export type CaseMode = 'keep' | 'lower' | 'upper' | 'title'
export type ExtensionMode = 'keep' | 'lower' | 'upper' | 'set' | 'remove'
export type DateSource = 'modified' | 'today'
export type DateFormat = 'YYYY-MM-DD' | 'YYYYMMDD' | 'DD-MM-YYYY'
export type SortOrder = 'added' | 'name' | 'modified'

export type NumberStyle = 'decimal' | 'lower' | 'upper' | 'roman'
export type NamingStyle = 'none' | 'sentence' | 'snake' | 'kebab' | 'camel' | 'pascal' | 'dot'
export type SeparatorStyle = 'keep' | 'space' | 'underscore' | 'hyphen' | 'dot' | 'none'
export type AdvancedSort = 'basic' | 'size' | 'extension'
export type FilterMode = 'glob' | 'regex'

export interface ReplaceRule {
  find: string
  replace: string
  regex: boolean
  matchCase: boolean
  firstOnly: boolean
}

export interface AdvancedOptions {
  /** Only rename files whose full name matches, e.g. "*.jpg; *.png" */
  filter: string
  filterMode: FilterMode
  filterInvert: boolean
  /** Extra find/replace rules, applied in order after the basic one */
  rules: ReplaceRule[]
  removeFirst: number
  removeLast: number
  /** 1-based start position; 0 turns it off */
  removeFrom: number
  removeCount: number
  insertText: string
  insertFrom: 'start' | 'end'
  /** Characters counted from insertFrom */
  insertOffset: number
  stripBrackets: boolean
  transliterate: boolean
  removeDigits: boolean
  removeSymbols: boolean
  separator: SeparatorStyle
  /** Zero-pad numbers already in the name to this many digits; 0 = off */
  padNumbersTo: number
  trimSpaces: boolean
  namingStyle: NamingStyle
  numberStyle: NumberStyle
  numberPerExtension: boolean
  sortBy: AdvancedSort
  sortDescending: boolean
  /** Overrides the basic date format when set, e.g. "YYYY-MM-DD_HH-mm-ss" */
  customDateFormat: string
  /** Use a photo's EXIF "date taken" for {date} and {time} when it has one */
  useDateTaken: boolean
  /** One new name per line, used for {name} in numbering order */
  nameList: string
  /** Longest base name (without extension); 0 = no limit */
  maxLength: number
  normalizeExtensions: boolean
  autoFixDuplicates: boolean
}

export interface RenameOptions {
  /** Tokens: {name} {n} {date} {ext} and the advanced ones in TOKEN_HELP */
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
  advanced: AdvancedOptions
}

export const DEFAULT_RULE: ReplaceRule = {
  find: '',
  replace: '',
  regex: false,
  matchCase: false,
  firstOnly: false,
}

export const DEFAULT_ADVANCED: AdvancedOptions = {
  filter: '',
  filterMode: 'glob',
  filterInvert: false,
  rules: [],
  removeFirst: 0,
  removeLast: 0,
  removeFrom: 0,
  removeCount: 0,
  insertText: '',
  insertFrom: 'start',
  insertOffset: 0,
  stripBrackets: false,
  transliterate: false,
  removeDigits: false,
  removeSymbols: false,
  separator: 'keep',
  padNumbersTo: 0,
  trimSpaces: false,
  namingStyle: 'none',
  numberStyle: 'decimal',
  numberPerExtension: false,
  sortBy: 'basic',
  sortDescending: false,
  customDateFormat: '',
  useDateTaken: false,
  nameList: '',
  maxLength: 0,
  normalizeExtensions: false,
  autoFixDuplicates: false,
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
  advanced: DEFAULT_ADVANCED,
}

/** Tokens a pattern can use, for the help text in the UI */
export const TOKEN_HELP: { token: string; text: string; advanced?: boolean }[] = [
  { token: '{name}', text: 'Current name, after find/replace and clean-up' },
  { token: '{n}', text: 'Number' },
  { token: '{date}', text: 'Date' },
  { token: '{ext}', text: 'Original extension' },
  {
    token: '{name:1-5}',
    text: 'Characters 1 to 5 of the name. {name:3} = first 3, {name:-3} = last 3',
    advanced: true,
  },
  { token: '{original}', text: 'Original name, before any changes', advanced: true },
  { token: '{time}', text: 'Time, as HH-mm-ss', advanced: true },
  { token: '{total}', text: 'How many files are being renamed', advanced: true },
  { token: '{size}', text: 'File size, e.g. 2.4 MB', advanced: true },
  { token: '{bytes}', text: 'File size in bytes', advanced: true },
  { token: '{folder}', text: 'Folder name (folder mode only)', advanced: true },
  {
    token: '{hash}',
    text: 'First 8 characters of the SHA-256 hash. {hash:16} for more',
    advanced: true,
  },
]

export interface FileInfo {
  name: string
  lastModified: number
  size?: number
}

/** Extra facts read from file contents, only when a rule needs them */
export interface FileMeta {
  /** SHA-256, hex */
  hash?: string
  /** EXIF date taken, ms since epoch */
  taken?: number
}

export interface RenameContext {
  today?: Date
  /** Keyed by index in the input list */
  meta?: Map<number, FileMeta>
  folderName?: string
}

export type Issue = 'duplicate' | 'empty' | 'too-long'

export interface RenameRow {
  /** Index in the input list */
  index: number
  original: string
  next: string
  changed: boolean
  issues: Issue[]
  /** Left alone because the filter didn't match */
  skipped: boolean
  /** Renamed with " (2)" etc. added to avoid a clash */
  deduped: boolean
}

export interface RenameResult {
  rows: RenameRow[]
  /** Set when a find, rule or filter pattern is an invalid regular expression */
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

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * Format with tokens YYYY YY MMMM MMM MM M DD D dddd ddd HH H mm ss.
 * Text in [brackets] is kept as is.
 */
export function formatDateCustom(d: Date, format: string): string {
  return format.replace(
    /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|ss/g,
    (m, literal: string | undefined) => {
      if (literal !== undefined) return literal
      switch (m) {
        case 'YYYY':
          return String(d.getFullYear())
        case 'YY':
          return String(d.getFullYear()).slice(-2)
        case 'MMMM':
          return MONTHS[d.getMonth()]
        case 'MMM':
          return MONTHS[d.getMonth()].slice(0, 3)
        case 'MM':
          return pad(d.getMonth() + 1, 2)
        case 'M':
          return String(d.getMonth() + 1)
        case 'DD':
          return pad(d.getDate(), 2)
        case 'D':
          return String(d.getDate())
        case 'dddd':
          return DAYS[d.getDay()]
        case 'ddd':
          return DAYS[d.getDay()].slice(0, 3)
        case 'HH':
          return pad(d.getHours(), 2)
        case 'H':
          return String(d.getHours())
        case 'mm':
          return pad(d.getMinutes(), 2)
        default:
          return pad(d.getSeconds(), 2)
      }
    },
  )
}

export function formatDate(d: Date, format: DateFormat): string {
  return formatDateCustom(d, format)
}

/** 1 -> a, 26 -> z, 27 -> aa */
export function toLetters(n: number): string {
  if (!Number.isInteger(n) || n < 1) return String(n)
  let out = ''
  while (n > 0) {
    n -= 1
    out = String.fromCharCode(97 + (n % 26)) + out
    n = Math.floor(n / 26)
  }
  return out
}

/** 1..3999 -> Roman numerals; anything else stays as digits */
export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n)
  const table: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ]
  let out = ''
  for (const [v, s] of table)
    while (n >= v) {
      out += s
      n -= v
    }
  return out
}

function formatNumber(n: number, style: NumberStyle, digits: number): string {
  switch (style) {
    case 'lower':
      return toLetters(n)
    case 'upper':
      return toLetters(n).toUpperCase()
    case 'roman':
      return toRoman(n)
    default:
      return pad(n, digits)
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

/** Split into words on spaces, _ - . and camelCase humps */
export function words(s: string): string[] {
  return s
    .replace(/(\p{Ll}|\d)(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
}

export function applyNamingStyle(s: string, style: NamingStyle): string {
  if (style === 'none') return s
  const w = words(s)
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()
  switch (style) {
    case 'sentence': {
      const joined = w.join(' ').toLowerCase()
      return joined.charAt(0).toUpperCase() + joined.slice(1)
    }
    case 'snake':
      return w.map((x) => x.toLowerCase()).join('_')
    case 'kebab':
      return w.map((x) => x.toLowerCase()).join('-')
    case 'dot':
      return w.map((x) => x.toLowerCase()).join('.')
    case 'camel':
      return w.map((x, i) => (i === 0 ? x.toLowerCase() : cap(x))).join('')
    case 'pascal':
      return w.map(cap).join('')
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** "*.jpg; IMG_??.png" -> one case-insensitive regex */
export function globToRegExp(glob: string): RegExp {
  const parts = glob
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => escapeRegExp(p).replace(/\\\*/g, '.*').replace(/\\\?/g, '.'))
  return new RegExp(`^(?:${parts.join('|')})$`, 'i')
}

// Characters Windows, macOS and Linux can't all store in a file name
// oxlint-disable-next-line no-control-regex
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g
// Direction marks can make a name look like something else: a<RTLO>gpj.exe shows as aexe.jpg
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
// Windows treats these as devices whatever the extension (CON.tar.gz, "nul .txt")
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])$/i

/** Make a name safe to save on any OS. */
export function sanitize(filename: string): string {
  let out = filename
    .replace(ILLEGAL, '_')
    .replace(BIDI, '')
    .replace(/[. ]+$/, '')
    .trim()
  const first = out.split('.')[0]
  if (RESERVED.test(first.trimEnd())) out = `${first.trimEnd()}_${out.slice(first.length)}`
  return out
}

/** Names as Windows and macOS compare them: ignoring case and how accents are written */
export function sameNameKey(name: string): string {
  return name.normalize('NFC').toLowerCase()
}

const EXT_ALIASES: Record<string, string> = {
  jpeg: 'jpg',
  jpe: 'jpg',
  tiff: 'tif',
  htm: 'html',
  mpeg: 'mpg',
  yml: 'yaml',
}

/** Characters as the user sees them, so emoji and accents count once */
function chars(s: string): string[] {
  return Array.from(s)
}

function compileRule(find: string, regex: boolean, matchCase: boolean, firstOnly = false) {
  const flags = (firstOnly ? '' : 'g') + (matchCase ? '' : 'i') + 'u'
  return new RegExp(regex ? find : escapeRegExp(find), flags)
}

interface Compiled {
  basic?: RegExp
  rules: { re: RegExp; replace: string }[]
  filter?: RegExp
  error?: string
}

function compile(options: RenameOptions): Compiled {
  const adv = options.advanced
  const out: Compiled = { rules: [] }
  try {
    if (options.find) out.basic = compileRule(options.find, options.useRegex, options.matchCase)
    for (const r of adv.rules)
      if (r.find)
        out.rules.push({
          re: compileRule(r.find, r.regex, r.matchCase, r.firstOnly),
          replace: r.replace,
        })
    if (adv.filter.trim())
      out.filter =
        adv.filterMode === 'regex' ? new RegExp(adv.filter, 'iu') : globToRegExp(adv.filter)
  } catch (e) {
    out.error = e instanceof Error ? e.message : 'Invalid regular expression'
  }
  return out
}

/** The clean-up steps from the Advanced tab, applied to the base name */
export function cleanUp(input: string, adv: AdvancedOptions): string {
  let s = input
  if (adv.stripBrackets) s = s.replace(/\s*(\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\})\s*/g, ' ')
  if (adv.removeFirst > 0) s = chars(s).slice(adv.removeFirst).join('')
  if (adv.removeLast > 0)
    s = chars(s)
      .slice(0, Math.max(0, chars(s).length - adv.removeLast))
      .join('')
  if (adv.removeFrom > 0 && adv.removeCount > 0) {
    const c = chars(s)
    c.splice(adv.removeFrom - 1, adv.removeCount)
    s = c.join('')
  }
  if (adv.insertText) {
    const c = chars(s)
    const offset = Math.max(0, Math.min(c.length, Math.floor(adv.insertOffset) || 0))
    const at = adv.insertFrom === 'start' ? offset : c.length - offset
    c.splice(at, 0, adv.insertText)
    s = c.join('')
  }
  if (adv.transliterate)
    s = s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/ß/g, 'ss')
      .replace(/[Ææ]/g, (m) => (m === 'Æ' ? 'AE' : 'ae'))
      .replace(/[Øø]/g, (m) => (m === 'Ø' ? 'O' : 'o'))
      .replace(/[Łł]/g, (m) => (m === 'Ł' ? 'L' : 'l'))
  if (adv.removeDigits) s = s.replace(/\d/g, '')
  if (adv.removeSymbols) s = s.replace(/[^\p{L}\p{N}\s_\-.]/gu, '')
  if (adv.padNumbersTo > 0) s = s.replace(/\d+/g, (d) => d.padStart(adv.padNumbersTo, '0'))
  if (adv.separator !== 'keep') {
    const sep = { space: ' ', underscore: '_', hyphen: '-', dot: '.', none: '' }[adv.separator]
    s = s.replace(/[\s_\-.]+/g, sep)
  }
  if (adv.trimSpaces) s = s.replace(/\s+/g, ' ').replace(/^[\s_\-.]+|[\s_\-.]+$/g, '')
  return s
}

/** The order files are numbered in. Returns input indexes. */
export function sortOrder(
  files: FileInfo[],
  sort: SortOrder,
  by: AdvancedSort = 'basic',
  descending = false,
): number[] {
  const idx = files.map((_, i) => i)
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  let cmp: ((a: number, b: number) => number) | undefined
  if (by === 'size') cmp = (a, b) => (files[a].size ?? 0) - (files[b].size ?? 0)
  else if (by === 'extension')
    cmp = (a, b) =>
      collator.compare(splitName(files[a].name)[1], splitName(files[b].name)[1]) ||
      collator.compare(files[a].name, files[b].name)
  else if (sort === 'name') cmp = (a, b) => collator.compare(files[a].name, files[b].name)
  else if (sort === 'modified') cmp = (a, b) => files[a].lastModified - files[b].lastModified
  if (cmp) {
    const c = cmp
    idx.sort((a, b) => c(a, b) || a - b)
  }
  if (descending) idx.reverse()
  return idx
}

function slice(name: string, spec: string): string {
  const c = chars(name)
  const m = /^(-?\d+)(?:-(\d+))?$/.exec(spec.trim())
  if (!m) return name
  const a = Number(m[1])
  if (m[2] !== undefined) return c.slice(Math.max(0, a - 1), Number(m[2])).join('')
  return a < 0 ? c.slice(a).join('') : c.slice(0, a).join('')
}

/** Does the pattern use a token that needs the file's contents read? */
export function needsHash(options: RenameOptions): boolean {
  return /\{hash(?::\d+)?\}/i.test(options.pattern)
}

export function computeRenames(
  files: FileInfo[],
  options: RenameOptions,
  ctx: RenameContext | Date = {},
): RenameResult {
  const { today = new Date(), meta, folderName = '' } = ctx instanceof Date ? { today: ctx } : ctx
  const adv = options.advanced ?? DEFAULT_ADVANCED
  const compiled = compile(options)
  const order = sortOrder(files, options.sort, adv.sortBy, adv.sortDescending)
  const digits = Math.max(1, Math.min(10, Math.floor(options.numberPad) || 1))
  const pattern = options.pattern.trim() === '' ? '{name}' : options.pattern
  const list = adv.nameList.split(/\r?\n/).map((l) => l.trim())
  const hasList = adv.nameList.trim() !== ''
  const dateFormat = adv.customDateFormat.trim() || options.dateFormat

  const included = (f: FileInfo) =>
    !compiled.filter || compiled.filter.test(f.name) !== adv.filterInvert
  const total = files.filter(included).length

  let position = 0
  const perExt = new Map<string, number>()

  const rows: RenameRow[] = order.map((fileIndex) => {
    const file = files[fileIndex]
    if (compiled.error || !included(file))
      return {
        index: fileIndex,
        original: file.name,
        next: file.name,
        changed: false,
        issues: [],
        skipped: !compiled.error,
        deduped: false,
      }

    const [origBase, ext] = splitName(file.name)
    const extKey = ext.toLowerCase()
    const slot = adv.numberPerExtension ? (perExt.get(extKey) ?? 0) : position
    perExt.set(extKey, (perExt.get(extKey) ?? 0) + 1)
    const listLine = hasList ? (list[position] ?? '') : undefined
    position++

    let name = origBase
    if (compiled.basic) name = name.replace(compiled.basic, options.replace)
    for (const r of compiled.rules) name = name.replace(r.re, r.replace)
    name = cleanUp(name, adv)
    if (listLine !== undefined && listLine !== '') name = listLine

    const n = options.numberStart + slot * options.numberStep
    const m = meta?.get(fileIndex)
    const when =
      adv.useDateTaken && m?.taken
        ? new Date(m.taken)
        : options.dateSource === 'today'
          ? today
          : new Date(file.lastModified)

    name = pattern.replace(
      /\{(name|original|n|date|time|ext|total|size|bytes|folder|hash)(?::([^}]*))?\}/gi,
      (whole, token: string, arg: string | undefined) => {
        switch (token.toLowerCase()) {
          case 'name':
            return arg ? slice(name, arg) : name
          case 'original':
            return arg ? slice(origBase, arg) : origBase
          case 'n':
            return formatNumber(n, adv.numberStyle, digits)
          case 'date':
            return formatDateCustom(when, dateFormat)
          case 'time':
            return formatDateCustom(when, 'HH-mm-ss')
          case 'ext':
            return ext
          case 'total':
            return String(total)
          case 'size':
            return file.size === undefined ? '' : formatBytes(file.size)
          case 'bytes':
            return file.size === undefined ? '' : String(file.size)
          case 'folder':
            return folderName
          case 'hash': {
            const len = Math.max(1, Math.min(64, Number(arg) || 8))
            return m?.hash ? m.hash.slice(0, len) : whole
          }
          default:
            return whole
        }
      },
    )
    name = applyCase(name, options.caseMode)
    name = applyNamingStyle(name, adv.namingStyle)
    if (adv.maxLength > 0) name = chars(name).slice(0, adv.maxLength).join('').trimEnd()

    let newExt = ext
    if (adv.normalizeExtensions) newExt = EXT_ALIASES[newExt.toLowerCase()] ?? newExt
    switch (options.extensionMode) {
      case 'lower':
        newExt = newExt.toLowerCase()
        break
      case 'upper':
        newExt = newExt.toUpperCase()
        break
      case 'set':
        newExt = options.newExtension.trim().replace(/^\.+/, '')
        break
      case 'remove':
        newExt = ''
        break
    }

    const next = sanitize(newExt ? `${name}.${newExt}` : name)
    return {
      index: fileIndex,
      original: file.name,
      next,
      changed: next !== file.name,
      issues: [],
      skipped: false,
      deduped: false,
    }
  })

  if (adv.autoFixDuplicates) {
    // Skipped files keep their names, so they claim theirs first
    const taken = new Set(rows.filter((r) => r.skipped).map((r) => sameNameKey(r.next)))
    for (const r of rows) {
      if (r.skipped) continue
      if (taken.has(sameNameKey(r.next))) {
        const [b, e] = splitName(r.next)
        let k = 2
        let candidate = r.next
        do candidate = `${b} (${k++})${e ? `.${e}` : ''}`
        while (taken.has(sameNameKey(candidate)))
        r.next = candidate
        r.changed = r.next !== r.original
        r.deduped = true
      }
      taken.add(sameNameKey(r.next))
    }
  }

  // Flag clashes the way Windows and macOS see them: case-insensitively
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(sameNameKey(r.next), (counts.get(sameNameKey(r.next)) ?? 0) + 1)
  for (const r of rows) {
    // A blank name, or only an extension left (".jpg") when the original had a name
    if (r.next === '' || (r.next.startsWith('.') && !r.original.startsWith('.')))
      r.issues.push('empty')
    if ((counts.get(sameNameKey(r.next)) ?? 0) > 1) r.issues.push('duplicate')
    if (new TextEncoder().encode(r.next).length > 255) r.issues.push('too-long')
  }

  return {
    rows,
    regexError: compiled.error,
    ok: !compiled.error && rows.every((r) => r.issues.length === 0),
  }
}

/** How many advanced settings differ from their defaults */
export function countAdvanced(adv: AdvancedOptions): number {
  let n = 0
  for (const key of Object.keys(DEFAULT_ADVANCED) as (keyof AdvancedOptions)[]) {
    if (key === 'rules') n += adv.rules.filter((r) => r.find).length
    else if (key === 'filterMode' || key === 'insertFrom') continue
    else if (key === 'removeCount' && adv.removeFrom === 0) continue
    else if (key === 'insertOffset' && !adv.insertText) continue
    else if (key === 'filterInvert' && !adv.filter.trim()) continue
    else if (adv[key] !== DEFAULT_ADVANCED[key]) n++
  }
  return n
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

/** Old and new names as CSV, for keeping a record of a batch rename */
export function toCsv(rows: RenameRow[]): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`
  return ['Original name,New name', ...rows.map((r) => `${q(r.original)},${q(r.next)}`)].join(
    '\r\n',
  )
}
