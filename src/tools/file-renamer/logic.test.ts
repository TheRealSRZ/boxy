import { describe, expect, it } from 'vitest'
import {
  computeRenames,
  DEFAULT_OPTIONS,
  planMoves,
  sanitize,
  splitName,
  type FileInfo,
  type RenameOptions,
} from './logic'

const jan5 = new Date(2026, 0, 5, 12).getTime()
const files: FileInfo[] = [
  { name: 'IMG_0003.JPG', lastModified: jan5 + 2000 },
  { name: 'IMG_0001.JPG', lastModified: jan5 },
  { name: 'IMG_0002.JPG', lastModified: jan5 + 1000 },
]
const today = new Date(2026, 11, 16)

function run(opts: Partial<RenameOptions>, list = files) {
  return computeRenames(list, { ...DEFAULT_OPTIONS, ...opts }, today)
}
const names = (opts: Partial<RenameOptions>, list = files) =>
  run(opts, list).rows.map((r) => r.next)

describe('splitName', () => {
  it('splits on the last dot', () => {
    expect(splitName('a.b.txt')).toEqual(['a.b', 'txt'])
    expect(splitName('README')).toEqual(['README', ''])
    expect(splitName('.gitignore')).toEqual(['.gitignore', ''])
  })
})

describe('computeRenames', () => {
  it('changes nothing by default', () => {
    const r = run({})
    expect(r.rows.map((x) => x.next)).toEqual(files.map((f) => f.name))
    expect(r.rows.every((x) => !x.changed)).toBe(true)
    expect(r.ok).toBe(true)
  })

  it('numbers files with padding in the chosen order', () => {
    expect(names({ pattern: 'Holiday {n}', sort: 'name' })).toEqual([
      'Holiday 01.JPG',
      'Holiday 02.JPG',
      'Holiday 03.JPG',
    ])
    expect(names({ pattern: '{n}', numberStart: 10, numberStep: 5, numberPad: 3 })).toEqual([
      '010.JPG',
      '015.JPG',
      '020.JPG',
    ])
  })

  it('sorts by modified date', () => {
    const r = run({ sort: 'modified' })
    expect(r.rows.map((x) => x.original)).toEqual(['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG'])
    expect(r.rows.map((x) => x.index)).toEqual([1, 2, 0])
  })

  it('inserts dates from the file or today', () => {
    expect(names({ pattern: '{date} {name}' })[1]).toBe('2026-01-05 IMG_0001.JPG')
    expect(
      names({ pattern: '{name}_{date}', dateSource: 'today', dateFormat: 'YYYYMMDD' })[0],
    ).toBe('IMG_0003_20261216.JPG')
  })

  it('finds and replaces text, case-insensitively by default', () => {
    expect(names({ find: 'img_', replace: 'Photo ' })[0]).toBe('Photo 0003.JPG')
    expect(names({ find: 'img_', replace: 'x', matchCase: true })[0]).toBe('IMG_0003.JPG')
  })

  it('supports regular expressions with groups', () => {
    expect(names({ find: 'IMG_0*(\\d+)', replace: 'pic-$1', useRegex: true })[0]).toBe('pic-3.JPG')
  })

  it('reports a broken regular expression instead of throwing', () => {
    const r = run({ find: '(', useRegex: true })
    expect(r.regexError).toBeTruthy()
    expect(r.ok).toBe(false)
  })

  it('changes case and extensions', () => {
    expect(names({ caseMode: 'lower', extensionMode: 'lower' })[0]).toBe('img_0003.jpg')
    expect(names({ caseMode: 'title' }, [{ name: 'my summer TRIP.txt', lastModified: 0 }])).toEqual(
      ['My Summer Trip.txt'],
    )
    expect(names({ extensionMode: 'set', newExtension: '.jpeg' })[0]).toBe('IMG_0003.jpeg')
    expect(names({ extensionMode: 'remove' })[0]).toBe('IMG_0003')
  })

  it('flags duplicates case-insensitively', () => {
    const r = run({ pattern: 'same' })
    expect(r.ok).toBe(false)
    expect(r.rows.every((x) => x.issues.includes('duplicate'))).toBe(true)
    const r2 = run({ pattern: 'a' }, [
      { name: 'x.txt', lastModified: 0 },
      { name: 'y.TXT', lastModified: 0 },
    ])
    expect(r2.rows[0].issues).toContain('duplicate')
  })

  it('flags names that end up empty', () => {
    const r = run({ find: 'IMG_\\d+', replace: '', useRegex: true })
    expect(r.rows[0].next).toBe('.JPG')
    expect(r.rows[0].issues).toContain('empty')
  })
})

describe('sanitize', () => {
  it('replaces characters that are illegal on Windows', () => {
    expect(sanitize('a:b*c?.txt')).toBe('a_b_c_.txt')
    expect(sanitize('report. ')).toBe('report')
    expect(sanitize('CON.txt')).toBe('CON_.txt')
  })
})

describe('planMoves', () => {
  const temp = (i: number) => `tmp${i}`

  it('renames directly when nothing collides', () => {
    expect(planMoves([{ from: 'a', to: 'b' }], temp)).toEqual([{ from: 'a', to: 'b' }])
  })

  it('skips unchanged names', () => {
    expect(planMoves([{ from: 'a', to: 'a' }], temp)).toEqual([])
  })

  it('uses temporary names for swaps', () => {
    expect(
      planMoves(
        [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'a' },
        ],
        temp,
      ),
    ).toEqual([
      { from: 'a', to: 'tmp0' },
      { from: 'b', to: 'tmp1' },
      { from: 'tmp0', to: 'b' },
      { from: 'tmp1', to: 'a' },
    ])
  })

  it('uses a temporary name for case-only changes', () => {
    expect(planMoves([{ from: 'a.JPG', to: 'a.jpg' }], temp)).toEqual([
      { from: 'a.JPG', to: 'tmp0' },
      { from: 'tmp0', to: 'a.jpg' },
    ])
  })
})

describe('sanitize: names that are unsafe on Windows or look like something else', () => {
  it('renames Windows device names whatever their extension', () => {
    expect(sanitize('CON.tar.gz')).toBe('CON_.tar.gz')
    expect(sanitize('nul .txt')).toBe('nul_.txt')
    expect(sanitize('CONIN$.txt')).toBe('CONIN$_.txt')
    expect(sanitize('com1')).toBe('com1_')
    expect(sanitize('console.txt')).toBe('console.txt')
  })

  it('removes direction marks and C1 control characters', () => {
    expect(sanitize('a\u202egpj.exe')).toBe('agpj.exe')
    expect(sanitize('a\u0085b.txt')).toBe('a_b.txt')
  })
})
