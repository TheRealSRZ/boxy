import { describe, expect, it } from 'vitest'
import {
  applyNamingStyle,
  cleanUp,
  computeRenames,
  countAdvanced,
  DEFAULT_ADVANCED,
  DEFAULT_OPTIONS,
  formatDateCustom,
  globToRegExp,
  toCsv,
  toLetters,
  toRoman,
  words,
  type AdvancedOptions,
  type FileInfo,
  type RenameContext,
  type RenameOptions,
} from './logic'

const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) =>
  new Date(y, mo - 1, d, h, mi, s).getTime()

function run(
  files: FileInfo[],
  adv: Partial<AdvancedOptions>,
  opts: Partial<RenameOptions> = {},
  ctx: RenameContext = {},
) {
  return computeRenames(
    files,
    { ...DEFAULT_OPTIONS, ...opts, advanced: { ...DEFAULT_ADVANCED, ...adv } },
    { today: new Date(2026, 11, 16), ...ctx },
  )
}
const f = (name: string, extra: Partial<FileInfo> = {}): FileInfo => ({
  name,
  lastModified: at(2026, 3, 9, 14, 5, 7),
  ...extra,
})
const names = (...args: Parameters<typeof run>) => run(...args).rows.map((r) => r.next)
const clean = (s: string, adv: Partial<AdvancedOptions>) =>
  cleanUp(s, { ...DEFAULT_ADVANCED, ...adv })

describe('helpers', () => {
  it('numbers with letters and Roman numerals', () => {
    expect([1, 26, 27, 52, 703].map(toLetters)).toEqual(['a', 'z', 'aa', 'az', 'aaa'])
    expect([1, 4, 9, 14, 40, 1994, 3999].map(toRoman)).toEqual([
      'I',
      'IV',
      'IX',
      'XIV',
      'XL',
      'MCMXCIV',
      'MMMCMXCIX',
    ])
    expect(toRoman(0)).toBe('0')
    expect(toLetters(0)).toBe('0')
  })

  it('formats custom dates', () => {
    const d = new Date(2026, 2, 9, 14, 5, 7)
    expect(formatDateCustom(d, 'YYYY-MM-DD_HH-mm-ss')).toBe('2026-03-09_14-05-07')
    expect(formatDateCustom(d, 'D MMM YY')).toBe('9 Mar 26')
    expect(formatDateCustom(d, 'dddd, MMMM D')).toBe('Monday, March 9')
    expect(formatDateCustom(d, '[Day] DD')).toBe('Day 09')
  })

  it('splits words and applies naming styles', () => {
    expect(words('myHolidayPhoto_2026-final.v2')).toEqual([
      'my',
      'Holiday',
      'Photo',
      '2026',
      'final',
      'v2',
    ])
    expect(words('HTMLParser')).toEqual(['HTML', 'Parser'])
    const s = 'My summer_trip-2026'
    expect(applyNamingStyle(s, 'snake')).toBe('my_summer_trip_2026')
    expect(applyNamingStyle(s, 'kebab')).toBe('my-summer-trip-2026')
    expect(applyNamingStyle(s, 'dot')).toBe('my.summer.trip.2026')
    expect(applyNamingStyle(s, 'camel')).toBe('mySummerTrip2026')
    expect(applyNamingStyle(s, 'pascal')).toBe('MySummerTrip2026')
    expect(applyNamingStyle('HELLO big_World', 'sentence')).toBe('Hello big world')
    expect(applyNamingStyle(s, 'none')).toBe(s)
  })

  it('turns globs into regexes', () => {
    const re = globToRegExp('*.jpg; IMG_??.png')
    expect(re.test('a.JPG')).toBe(true)
    expect(re.test('IMG_01.png')).toBe(true)
    expect(re.test('IMG_001.png')).toBe(false)
    expect(re.test('a.jpeg')).toBe(false)
  })
})

describe('clean-up steps', () => {
  it('strips bracketed text', () => {
    expect(clean('Song (Official Video) [HD] {x}', { stripBrackets: true, trimSpaces: true })).toBe(
      'Song',
    )
  })

  it('removes characters from the start, end and middle', () => {
    expect(clean('abcdefgh', { removeFirst: 2 })).toBe('cdefgh')
    expect(clean('abcdefgh', { removeLast: 3 })).toBe('abcde')
    expect(clean('abcdefgh', { removeFrom: 3, removeCount: 2 })).toBe('abefgh')
    expect(clean('abc', { removeFirst: 10 })).toBe('')
    expect(clean('😀abc', { removeFirst: 1 })).toBe('abc')
  })

  it('inserts text from the start or end', () => {
    expect(clean('report', { insertText: 'final_', insertOffset: 0 })).toBe('final_report')
    expect(clean('report', { insertText: '-', insertOffset: 3 })).toBe('rep-ort')
    expect(clean('report', { insertText: '_v2', insertFrom: 'end', insertOffset: 0 })).toBe(
      'report_v2',
    )
    expect(clean('report', { insertText: 'X', insertFrom: 'end', insertOffset: 2 })).toBe('repoXrt')
    expect(clean('abc', { insertText: 'X', insertOffset: 99 })).toBe('abcX')
  })

  it('transliterates accents', () => {
    expect(clean('Café Ñandú Straße Øre', { transliterate: true })).toBe('Cafe Nandu Strasse Ore')
  })

  it('removes digits and symbols', () => {
    expect(clean('track 01 - intro', { removeDigits: true })).toBe('track  - intro')
    expect(clean('Hello! #1 (draft) ✨', { removeSymbols: true })).toBe('Hello 1 draft ')
  })

  it('pads numbers already in the name', () => {
    expect(clean('ep1 part 12 of 3', { padNumbersTo: 3 })).toBe('ep001 part 012 of 003')
  })

  it('converts separators and trims', () => {
    expect(clean('my  file_name-v2', { separator: 'underscore' })).toBe('my_file_name_v2')
    expect(clean('my file', { separator: 'none' })).toBe('myfile')
    expect(clean('  lots   of   space _', { trimSpaces: true })).toBe('lots of space')
  })
})

describe('advanced computeRenames', () => {
  const photos = [
    f('IMG_3.JPG', { size: 3000 }),
    f('IMG_1.jpeg', { size: 1000 }),
    f('notes.txt', { size: 2000 }),
    f('IMG_2.jpg', { size: 500 }),
  ]

  it('only renames files matching the filter', () => {
    const r = run(photos, { filter: '*.jpg; *.jpeg' }, { pattern: 'photo {n}' })
    expect(r.rows.map((x) => x.next)).toEqual([
      'photo 01.JPG',
      'photo 02.jpeg',
      'notes.txt',
      'photo 03.jpg',
    ])
    expect(r.rows[2].skipped).toBe(true)
  })

  it('inverts a filter and supports regex filters', () => {
    expect(names(photos, { filter: '*.txt', filterInvert: true }, { pattern: 'x{n}' })[2]).toBe(
      'notes.txt',
    )
    expect(
      names(photos, { filter: '^IMG_[12]', filterMode: 'regex' }, { pattern: 'x{n}' }),
    ).toEqual(['IMG_3.JPG', 'x01.jpeg', 'notes.txt', 'x02.jpg'])
  })

  it('reports a bad regex in a rule or filter', () => {
    expect(run(photos, { filter: '(', filterMode: 'regex' }).regexError).toBeTruthy()
    expect(
      run(photos, {
        rules: [{ find: '[', replace: '', regex: true, matchCase: false, firstOnly: false }],
      }).ok,
    ).toBe(false)
  })

  it('applies extra find/replace rules in order, including first-only', () => {
    const rules = [
      { find: 'a', replace: 'b', regex: false, matchCase: false, firstOnly: true },
      { find: 'b', replace: 'c', regex: false, matchCase: true, firstOnly: false },
    ]
    expect(names([f('aaa.txt')], { rules })).toEqual(['caa.txt'])
  })

  it('numbers with styles, per extension and by size or extension', () => {
    expect(names(photos.slice(0, 2), { numberStyle: 'roman' }, { pattern: '{n}' })).toEqual([
      'I.JPG',
      'II.jpeg',
    ])
    expect(names(photos.slice(0, 2), { numberStyle: 'upper' }, { pattern: '{n}' })).toEqual([
      'A.JPG',
      'B.jpeg',
    ])
    expect(
      names(
        [f('a.jpg'), f('b.png'), f('c.JPG'), f('d.png')],
        { numberPerExtension: true },
        { pattern: '{n}' },
      ),
    ).toEqual(['01.jpg', '01.png', '02.JPG', '02.png'])
    expect(run(photos, { sortBy: 'size' }).rows.map((x) => x.original)).toEqual([
      'IMG_2.jpg',
      'IMG_1.jpeg',
      'notes.txt',
      'IMG_3.JPG',
    ])
    expect(run(photos, { sortBy: 'size', sortDescending: true }).rows[0].original).toBe('IMG_3.JPG')
    // jpeg sorts before jpg; within an extension, by name
    expect(run(photos, { sortBy: 'extension' }).rows.map((x) => x.original)).toEqual([
      'IMG_1.jpeg',
      'IMG_2.jpg',
      'IMG_3.JPG',
      'notes.txt',
    ])
  })

  it('fills every token', () => {
    const r = names(
      [f('Holiday photo.jpg', { size: 2_500_000 })],
      { customDateFormat: 'YYYYMMDD' },
      {
        pattern:
          '{name:3}~{name:-5}~{name:2-4}~{original}~{date}~{time}~{total}~{size}~{bytes}~{folder}~{ext}',
      },
      { folderName: 'Trips' },
    )
    expect(r).toEqual([
      'Hol~photo~oli~Holiday photo~20260309~14-05-07~1~2.4 MB~2500000~Trips~jpg.jpg',
    ])
  })

  it('uses hashes and photo dates when they have been read', () => {
    const meta = new Map([[0, { hash: 'abcdef0123456789', taken: at(2019, 7, 1, 8, 30) }]])
    expect(
      names([f('p.jpg')], { useDateTaken: true }, { pattern: '{date} {hash}' }, { meta }),
    ).toEqual(['2019-07-01 abcdef01.jpg'])
    expect(names([f('p.jpg')], {}, { pattern: '{hash:12}' }, { meta })).toEqual([
      'abcdef012345.jpg',
    ])
    // Without "date taken" switched on, the modified date is used
    expect(names([f('p.jpg')], {}, { pattern: '{date}' }, { meta })).toEqual(['2026-03-09.jpg'])
    // A photo with no EXIF date falls back to the modified date
    expect(
      names([f('p.jpg')], { useDateTaken: true }, { pattern: '{date}' }, { meta: new Map() }),
    ).toEqual(['2026-03-09.jpg'])
  })

  it('takes names from a pasted list, in numbering order', () => {
    const r = names(
      [f('b.mp3'), f('a.mp3'), f('c.mp3')],
      { nameList: 'Intro\nVerse\n\n' },
      { pattern: '{n} {name}', sort: 'name' },
    )
    expect(r).toEqual(['01 Intro.mp3', '02 Verse.mp3', '03 c.mp3'])
  })

  it('applies naming style after the pattern, then the length limit', () => {
    expect(names([f('My Trip Photos.JPG')], { namingStyle: 'kebab' })).toEqual([
      'my-trip-photos.JPG',
    ])
    expect(names([f('abcdefghij.txt')], { maxLength: 4 })).toEqual(['abcd.txt'])
  })

  it('normalizes common extensions before the basic extension rule', () => {
    expect(names([f('a.JPEG'), f('b.tiff'), f('c.htm')], { normalizeExtensions: true })).toEqual([
      'a.jpg',
      'b.tif',
      'c.html',
    ])
    expect(names([f('a.JPEG')], { normalizeExtensions: true }, { extensionMode: 'upper' })).toEqual(
      ['a.JPG'],
    )
  })

  it('fixes duplicates automatically, avoiding files the filter left alone', () => {
    const r = run(
      [f('x.jpg'), f('y.jpg'), f('photo (2).jpg'), f('z.jpg')],
      { autoFixDuplicates: true, filter: '?.jpg' },
      { pattern: 'photo' },
    )
    expect(r.rows.map((x) => x.next)).toEqual([
      'photo.jpg',
      'photo (3).jpg',
      'photo (2).jpg',
      'photo (4).jpg',
    ])
    expect(r.ok).toBe(true)
    expect(r.rows[1].deduped).toBe(true)
  })

  it('still flags duplicates when auto-fix is off', () => {
    expect(run([f('x.jpg'), f('y.jpg')], {}, { pattern: 'same' }).ok).toBe(false)
  })
})

describe('countAdvanced and CSV', () => {
  it('counts only settings that change something', () => {
    expect(countAdvanced(DEFAULT_ADVANCED)).toBe(0)
    expect(
      countAdvanced({ ...DEFAULT_ADVANCED, filterMode: 'regex', insertOffset: 3, removeCount: 2 }),
    ).toBe(0)
    expect(
      countAdvanced({
        ...DEFAULT_ADVANCED,
        filter: '*.jpg',
        filterInvert: true,
        transliterate: true,
        rules: [
          { find: 'a', replace: '', regex: false, matchCase: false, firstOnly: false },
          { find: '', replace: '', regex: false, matchCase: false, firstOnly: false },
        ],
      }),
    ).toBe(4)
  })

  it('writes a CSV log with quotes escaped', () => {
    const r = run([f('a "b".txt')], {}, { pattern: 'c' })
    expect(toCsv(r.rows)).toBe('Original name,New name\r\n"a ""b"".txt","c.txt"')
  })
})
