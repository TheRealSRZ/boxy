/** What kind of image a file is, read from its name, type and first bytes. No DOM. */

/** What the input file is, from its type or extension */
export type InputKind =
  'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'bmp' | 'svg' | 'ico' | 'heic' | 'tiff' | 'other'

export function inputKind(name: string, type = ''): InputKind {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const t = type.toLowerCase()
  if (t === 'image/jpeg' || ['jpg', 'jpeg', 'jpe', 'jfif'].includes(ext)) return 'jpeg'
  if (t === 'image/png' || ext === 'png') return 'png'
  if (t === 'image/webp' || ext === 'webp') return 'webp'
  if (t === 'image/avif' || ext === 'avif') return 'avif'
  if (t === 'image/gif' || ext === 'gif') return 'gif'
  if (t === 'image/bmp' || ext === 'bmp') return 'bmp'
  if (t === 'image/svg+xml' || ext === 'svg') return 'svg'
  if (t === 'image/x-icon' || t === 'image/vnd.microsoft.icon' || ext === 'ico') return 'ico'
  if (t === 'image/heic' || t === 'image/heif' || ['heic', 'heif'].includes(ext)) return 'heic'
  if (t === 'image/tiff' || ['tif', 'tiff'].includes(ext)) return 'tiff'
  return 'other'
}

/** For a file input: every image Boxy can open */
export const IMAGE_ACCEPT =
  'image/*,.heic,.heif,.tif,.tiff,.avif,.webp,.jpg,.jpeg,.jfif,.png,.gif,.bmp,.svg,.ico'

/** Where a JPEG's EXIF orientation value is stored, and what it is */
function findOrientation(bytes: Uint8Array): { at: number; le: boolean; value: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let i = 2
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1]
    if (marker === 0xda || marker === 0xd9) return null // image data starts: no EXIF found
    const len = (bytes[i + 2] << 8) | bytes[i + 3]
    const isExif =
      marker === 0xe1 && String.fromCharCode(...bytes.subarray(i + 4, i + 10)) === 'Exif\0\0'
    if (isExif) {
      const tiff = i + 10
      const end = Math.min(bytes.length, i + 2 + len)
      const le = bytes[tiff] === 0x49 // "II" = little endian
      const u16 = (o: number) =>
        le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]
      const u32 = (o: number) =>
        le
          ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
          : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0
      const ifd = tiff + u32(tiff + 4)
      if (ifd + 2 > end) return null
      const count = u16(ifd)
      for (let k = 0; k < count; k++) {
        const entry = ifd + 2 + k * 12
        if (entry + 12 > end) return null
        if (u16(entry) !== 0x0112) continue
        return { at: entry + 8, le, value: u16(entry + 8) }
      }
      return null
    }
    i += 2 + len
  }
  return null
}

/** A JPEG's EXIF orientation, 1 to 8. 1 (as stored) when there is none. */
export function jpegOrientation(bytes: Uint8Array): number {
  const found = findOrientation(bytes)
  return found && found.value >= 1 && found.value <= 8 ? found.value : 1
}

/**
 * A copy of a JPEG with its EXIF orientation set to 1 ("as stored"), so the
 * browser draws the pixels without turning them. Returns null when the file has
 * no orientation to change. Browsers don't all honour imageOrientation: 'none'.
 */
export function jpegWithoutOrientation(bytes: Uint8Array): Uint8Array | null {
  const found = findOrientation(bytes)
  if (!found || found.value === 1) return null
  const out = bytes.slice()
  out[found.at] = found.le ? 1 : 0
  out[found.at + 1] = found.le ? 0 : 1
  return out
}
