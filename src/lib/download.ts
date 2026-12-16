export interface NamedBlob {
  name: string
  blob: Blob
}

/** Save one Blob to the user's Downloads folder. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
  // Give the browser a moment to start the download before freeing the memory
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Make duplicate names unique: a.txt, a.txt -> a.txt, a (2).txt */
export function dedupeNames(names: string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((name) => {
    const key = name.toLowerCase()
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count === 1) return name
    const dot = name.lastIndexOf('.')
    return dot > 0 ? `${name.slice(0, dot)} (${count})${name.slice(dot)}` : `${name} (${count})`
  })
}

/** Zip several files with JSZip (loaded only when needed). */
export async function zipFiles(
  files: NamedBlob[],
  onProgress?: (percent: number) => void,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const names = dedupeNames(files.map((f) => f.name))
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
