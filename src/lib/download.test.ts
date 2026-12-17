import { describe, expect, it } from 'vitest'
import { dedupeNames, safeName } from './download'

describe('dedupeNames', () => {
  it('leaves unique names alone', () => {
    expect(dedupeNames(['a.txt', 'b.txt'])).toEqual(['a.txt', 'b.txt'])
  })

  it('numbers duplicates before the extension, ignoring case', () => {
    expect(dedupeNames(['a.txt', 'A.txt', 'a.txt'])).toEqual(['a.txt', 'A (2).txt', 'a (3).txt'])
  })

  it('handles names without an extension', () => {
    expect(dedupeNames(['notes', 'notes'])).toEqual(['notes', 'notes (2)'])
  })
})

describe('dedupeNames never repeats a name', () => {
  it('skips numbers already taken', () => {
    expect(dedupeNames(['a (2).txt', 'a.txt', 'a.txt'])).toEqual([
      'a (2).txt',
      'a.txt',
      'a (3).txt',
    ])
  })

  it('treats differently composed accents as the same name', () => {
    const out = dedupeNames(['caf\u00e9.txt', 'cafe\u0301.txt'])
    expect(out[1]).toBe('cafe\u0301 (2).txt')
  })
})

describe('safeName', () => {
  it('removes folders so a ZIP entry stays in its folder', () => {
    expect(safeName('../../evil.bat')).toBe('.._.._evil.bat')
    expect(safeName('..\\..\\evil.bat')).toBe('.._.._evil.bat')
    expect(safeName('/etc/passwd')).toBe('_etc_passwd')
  })

  it('removes direction marks and control characters', () => {
    expect(safeName('a\u202egpj.exe')).toBe('agpj.exe')
    expect(safeName('a\u0000b\u009f.txt')).toBe('a_b_.txt')
  })

  it('never gives an empty name or a bare dot name', () => {
    expect(safeName('..')).toBe('file')
    expect(safeName(' . ', 'x')).toBe('x')
    expect(safeName('.env')).toBe('.env')
  })
})
