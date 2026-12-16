import { describe, expect, it } from 'vitest'
import { parseOS } from './os'

const UA = {
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  cros: 'Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
}

describe('parseOS', () => {
  it('prefers the client hints platform', () => {
    expect(parseOS('Windows', UA.linux)).toBe('windows')
    expect(parseOS('macOS', UA.win)).toBe('macos')
    expect(parseOS('Chrome OS', UA.linux)).toBe('chromeos')
    expect(parseOS('Android', UA.linux)).toBe('android')
    expect(parseOS('Linux', UA.win)).toBe('linux')
  })

  it('falls back to the user agent string', () => {
    expect(parseOS(undefined, UA.win)).toBe('windows')
    expect(parseOS(undefined, UA.mac)).toBe('macos')
    expect(parseOS(undefined, UA.linux)).toBe('linux')
    expect(parseOS('', UA.android)).toBe('android')
    expect(parseOS(undefined, UA.iphone)).toBe('ios')
    expect(parseOS(undefined, UA.cros)).toBe('chromeos')
  })

  it('spots an iPad that reports itself as a Mac', () => {
    expect(parseOS(undefined, UA.mac, 5)).toBe('ios')
  })

  it('returns unknown when nothing matches', () => {
    expect(parseOS(undefined, 'SomeBot/1.0')).toBe('unknown')
  })
})
