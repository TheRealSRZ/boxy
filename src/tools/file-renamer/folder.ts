import { planMoves } from './logic'

// Minimal types for the File System Access API (Chrome and Edge only)
interface FsFileHandle {
  kind: 'file'
  name: string
  getFile(): Promise<File>
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>
  move?: (newName: string) => Promise<void>
}
interface FsDirHandle {
  kind: 'directory'
  name: string
  values(): AsyncIterable<FsFileHandle | FsDirHandle>
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FsFileHandle>
  removeEntry(name: string): Promise<void>
}

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FsDirHandle>
  }
}

export type DirHandle = FsDirHandle

export function canRenameInFolder(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

export interface FolderContents {
  dir: FsDirHandle
  files: File[]
  /** Names of sub-folders, which a file can't be renamed to */
  folderNames: string[]
}

/** Ask for a folder and list the files directly inside it (not sub-folders). */
export async function pickFolder(): Promise<FolderContents | null> {
  if (!window.showDirectoryPicker) return null
  let dir: FsDirHandle
  try {
    dir = await window.showDirectoryPicker({ mode: 'readwrite' })
  } catch {
    return null // the user cancelled
  }
  const files: File[] = []
  const folderNames: string[] = []
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') files.push(await entry.getFile())
    else folderNames.push(entry.name)
  }
  return { dir, files, folderNames }
}

/** Whether anything (a file or a folder) already has this name */
async function taken(dir: FsDirHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name)
    return true
  } catch (e) {
    return !(e instanceof DOMException && e.name === 'NotFoundError')
  }
}

async function moveOne(dir: FsDirHandle, from: string, to: string): Promise<void> {
  // Never write over a file: one made after the folder was opened, or one whose
  // name only looks different (é written two ways is one name on a Mac)
  if (await taken(dir, to)) throw new Error(`Something named "${to}" is already in the folder.`)
  const handle = await dir.getFileHandle(from)
  if (typeof handle.move === 'function') {
    await handle.move(to)
    return
  }
  // Older browsers: copy to the new name, then delete the old file
  const file = await handle.getFile()
  const target = await dir.getFileHandle(to, { create: true })
  const w = await target.createWritable()
  await w.write(file)
  await w.close()
  await dir.removeEntry(from)
}

export interface FolderRenameResult {
  done: { from: string; to: string }[]
  failed?: { from: string; to: string; message: string }
}

/** Rename files in the folder. Stops at the first failure and reports what was done. */
export async function renameInFolder(
  dir: FsDirHandle,
  renames: { from: string; to: string }[],
  onProgress?: (done: number, total: number) => void,
): Promise<FolderRenameResult> {
  const stamp = Date.now().toString(36)
  const steps = planMoves(renames, (i) => `.boxy-rename-${stamp}-${i}`)
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    try {
      await moveOne(dir, s.from, s.to)
    } catch (e) {
      return {
        done: finished(renames, steps.slice(0, i)),
        failed: { ...s, message: e instanceof Error ? e.message : String(e) },
      }
    }
    onProgress?.(i + 1, steps.length)
  }
  return { done: renames.filter((r) => r.from !== r.to) }
}

/** A rename is complete once a step has written its final name. */
function finished(
  renames: { from: string; to: string }[],
  stepsRun: { from: string; to: string }[],
) {
  return renames.filter((r) => r.from !== r.to && stepsRun.some((s) => s.to === r.to))
}
