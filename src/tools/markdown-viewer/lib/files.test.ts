import { describe, expect, test } from 'vitest'
import {
  addFiles,
  decodeText,
  emptyLibrary,
  findAsset,
  findDoc,
  resolvePath,
  textStats,
  textToSave,
} from './files'

function file(path: string, body = 'x'): File {
  const f = new File([body], path.split('/').pop()!)
  Object.defineProperty(f, 'webkitRelativePath', { value: path })
  return f
}

describe('resolvePath', () => {
  test('relative to the document', () => {
    expect(resolvePath('repo/docs/a.md', 'img/x.png')).toBe('repo/docs/img/x.png')
    expect(resolvePath('repo/docs/a.md', '../README.md#top')).toBe('repo/README.md')
    expect(resolvePath('repo/docs/a.md', './b%20c.md?raw=1')).toBe('repo/docs/b c.md')
  })
  test('a leading / is the top of the opened folder', () => {
    expect(resolvePath('repo/docs/a.md', '/assets/logo.svg')).toBe('repo/assets/logo.svg')
  })
  test('web addresses are not files', () => {
    expect(resolvePath('a.md', 'https://x.com/a.png')).toBeUndefined()
    expect(resolvePath('a.md', '//x.com/a.png')).toBeUndefined()
    expect(resolvePath('a.md', 'mailto:a@b.c')).toBeUndefined()
  })
})

describe('opening files', () => {
  test('READMEs and shallow files first; build folders skipped', () => {
    const r = addFiles(emptyLibrary(), [
      file('repo/docs/guide.md'),
      file('repo/README.md'),
      file('repo/node_modules/pkg/README.md'),
      file('repo/.github/notes.md'),
      file('repo/img/logo.png'),
    ])
    expect(r.library.docs.map((d) => d.path)).toEqual(['repo/README.md', 'repo/docs/guide.md'])
    expect(r.first).toBe('repo/README.md')
    expect(r.ignored).toBe(2)
    expect(findAsset(r.library, 'repo/README.md', 'img/logo.png')?.name).toBe('logo.png')
    expect(findAsset(r.library, 'repo/docs/guide.md', '../IMG/Logo.PNG')?.name).toBe('logo.png')
    expect(findDoc(r.library, 'repo/README.md', 'docs/guide.md#setup')?.path).toBe(
      'repo/docs/guide.md',
    )
  })

  test('loose files are matched by name', () => {
    const lib = addFiles(emptyLibrary(), [new File(['x'], 'a.md'), new File(['x'], 'shot.png')])
    expect(findAsset(lib.library, 'a.md', 'images/shot.png')?.name).toBe('shot.png')
    expect(findAsset(lib.library, 'a.md', 'images/other.png')).toBeUndefined()
  })
})

describe('text', () => {
  test('UTF-8, UTF-8 with BOM and UTF-16 from Notepad', () => {
    const enc = new TextEncoder()
    expect(decodeText(enc.encode('héllo'))).toBe('héllo')
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode('hi')]))).toBe('hi')
    const le = new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0])
    expect(decodeText(le)).toBe('hi')
  })
  test('Windows line endings come back when saving', () => {
    expect(textToSave({ path: 'a', name: 'a', text: 'a\nb', crlf: true })).toBe('a\r\nb')
    expect(textToSave({ path: 'a', name: 'a', text: 'a\nb' })).toBe('a\nb')
  })
  test('word count', () => {
    expect(textStats('Hello, world! It’s 2026.').words).toBe(4)
  })
})
