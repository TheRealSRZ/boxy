import type { FileMeta } from './logic'

/** SHA-256 of the whole file, as hex. Reads the file into memory. */
export async function hashFile(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

const PHOTO = /\.(jpe?g|heic|heif|tiff?|png|webp|avif)$/i

/** EXIF "date taken" of a photo, or undefined. Loads the EXIF reader only when first needed. */
export async function readDateTaken(file: File): Promise<number | undefined> {
  if (!PHOTO.test(file.name)) return undefined
  try {
    const { default: exifr } = await import('exifr/dist/lite.esm.mjs')
    // The lite build can't "pick" tags, so read the default set (TIFF and EXIF only)
    const tags = (await exifr.parse(file, { gps: false, ifd1: false, interop: false })) as
      { DateTimeOriginal?: Date; CreateDate?: Date } | undefined
    const d = tags?.DateTimeOriginal ?? tags?.CreateDate
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : undefined
  } catch {
    return undefined
  }
}

export async function readMeta(
  file: File,
  want: { hash: boolean; taken: boolean },
  previous?: FileMeta,
): Promise<FileMeta> {
  const out: FileMeta = { ...previous }
  if (want.hash && out.hash === undefined) out.hash = await hashFile(file)
  if (want.taken && !('taken' in out)) out.taken = await readDateTaken(file)
  return out
}
