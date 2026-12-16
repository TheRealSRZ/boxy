import { describe, expect, it } from 'vitest'
import { dedupeNames } from './download'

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
