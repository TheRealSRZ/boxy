export interface NamedBlob {
  name: string
  blob: Blob
}

// oxlint-disable-next-line no-control-regex
const UNSAFE = /[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g

/**
 * Make a name safe to save or put in a ZIP: no folders (so a ZIP can't write
 * outside the folder it's unpacked into), no characters Windows forbids, no
 * control characters, and no direction marks that make a name look like
 * something else (a<RTLO>gpj.exe shows as aexe.jpg).
 */
export function safeName(name: string, fallback = 'file'): string {
  const cleaned = name
    .replace(UNSAFE, '_')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/^\s+|[\s.]+$/g, '')
  return cleaned || fallback
}

/** Save one Blob to the user's Downloads folder. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = safeName(filename)
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
  // Give the browser a moment to start the download before freeing the memory
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Make duplicate names unique: a.txt, a.txt -> a.txt, a (2).txt. A made-up
 * name never repeats one already used, so no file is lost from a ZIP.
 */
export function dedupeNames(names: string[]): string[] {
  const key = (n: string) => n.normalize('NFC').toLowerCase()
  const used = new Set<string>()
  const counts = new Map<string, number>()
  // Names already unique keep their name, even if a made-up one would clash later
  const wanted = new Map<string, number>()
  for (const n of names) wanted.set(key(n), (wanted.get(key(n)) ?? 0) + 1)
  return names.map((name) => {
    let out = name
    if (used.has(key(name))) {
      const dot = name.lastIndexOf('.')
      let count = counts.get(key(name)) ?? 1
      do {
        count++
        out = dot > 0 ? `${name.slice(0, dot)} (${count})${name.slice(dot)}` : `${name} (${count})`
      } while (used.has(key(out)) || wanted.has(key(out)))
      counts.set(key(name), count)
    }
    used.add(key(out))
    return out
  })
}

/** Zip several files with JSZip (loaded only when needed). */
export async function zipFiles(
  files: NamedBlob[],
  onProgress?: (percent: number) => void,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const names = dedupeNames(files.map((f) => safeName(f.name)))
  files.forEach((f, i) => zip.file(names[i], f.blob))
  return zip.generateAsync({ type: 'blob' }, (meta) => onProgress?.(meta.percent))
}

/** One file downloads as itself; several download as one ZIP. */
export async function downloadFiles(
  files: NamedBlob[],
  zipName = 'boxy-files.zip',
  onProgress?: (percent: number) => void,
): Promise<void> {
  if (files.length === 0) return
  if (files.length === 1) {
    downloadBlob(files[0].blob, files[0].name)
    return
  }
  downloadBlob(await zipFiles(files, onProgress), zipName)
}
