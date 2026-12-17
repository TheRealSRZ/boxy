import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Notify } from '../../../components/toastContext'
import type { Rotation } from '../lib/merge'
import { closeDoc, openDoc, PdfLockedError } from '../../../lib/pdfjs'

export interface PdfItem {
  id: number
  file: File
  /** reading = still opening; locked = needs a password */
  state: 'reading' | 'ready' | 'locked' | 'error'
  pages: number
  password?: string
  /** The last password typed was wrong */
  wrong?: boolean
  error?: string
  /** Merge: which pages to take (empty = all) and how far to turn them */
  range: string
  rotate: Rotation
}

let nextId = 1

/**
 * A list of PDFs, each opened with pdf.js to count its pages and find out if
 * it needs a password. One toast sums up any that couldn't be opened.
 */
export function usePdfFiles(notify: Notify, { single = false } = {}) {
  const [items, setItems] = useState<PdfItem[]>([])
  const itemsRef = useRef(items)
  useLayoutEffect(() => {
    itemsRef.current = items
  }, [items])

  // Free pdf.js memory when the tool is closed
  useEffect(() => () => itemsRef.current.forEach((i) => closeDoc(i.file)), [])

  const patch = useCallback((id: number, change: Partial<PdfItem>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)))
  }, [])

  /** Open a file; resolves to its new state */
  const inspect = useCallback(
    async (id: number, file: File, password?: string): Promise<PdfItem['state']> => {
      try {
        const doc = await openDoc(file, password)
        patch(id, { state: 'ready', pages: doc.numPages, password, wrong: false })
        return 'ready'
      } catch (e) {
        if (e instanceof PdfLockedError) {
          patch(id, { state: 'locked', wrong: e.wrong })
          return 'locked'
        }
        patch(id, {
          state: 'error',
          error: e instanceof Error ? e.message : "This file couldn't be opened.",
        })
        return 'error'
      }
    },
    [patch],
  )

  const add = useCallback(
    async (files: File[]) => {
      const added: PdfItem[] = files.map((file) => ({
        id: nextId++,
        file,
        state: 'reading',
        pages: 0,
        range: '',
        rotate: 0,
      }))
      if (single) itemsRef.current.forEach((i) => closeDoc(i.file))
      setItems((prev) => (single ? added.slice(0, 1) : [...prev, ...added]))
      const states = await Promise.all(added.map((a) => inspect(a.id, a.file)))
      const locked = added.filter((_, i) => states[i] === 'locked')
      const broken = added.filter((_, i) => states[i] === 'error')
      if (locked.length)
        notify({
          kind: 'warning',
          id: 'pdf-locked',
          title:
            locked.length === 1
              ? `${locked[0].file.name} needs a password`
              : `${locked.length} PDFs need a password`,
          detail: 'Type the password where the file is listed to unlock it.',
        })
      if (broken.length)
        notify({
          kind: 'error',
          id: 'pdf-broken',
          title:
            broken.length === 1
              ? `Couldn't open ${broken[0].file.name}`
              : `Couldn't open ${broken.length} files`,
          detail:
            broken.length === 1
              ? "It isn't a PDF, or it's damaged. Remove it, or try another copy."
              : "They aren't PDFs, or they're damaged. Remove them, or try other copies.",
        })
    },
    [inspect, notify, single],
  )

  const unlock = useCallback(
    async (id: number, password: string) => {
      const item = itemsRef.current.find((i) => i.id === id)
      if (!item) return
      patch(id, { state: 'reading' })
      const state = await inspect(id, item.file, password)
      if (state === 'ready')
        notify({ kind: 'success', id: 'pdf-locked', title: `Unlocked ${item.file.name}` })
      else if (state === 'locked')
        notify({
          kind: 'error',
          id: 'pdf-locked',
          title: "That password isn't right",
          detail: `Check the password for ${item.file.name}. Capitals matter.`,
        })
    },
    [inspect, notify, patch],
  )

  const remove = useCallback((id: number) => {
    const item = itemsRef.current.find((i) => i.id === id)
    if (item) closeDoc(item.file)
    setItems((prev) => prev.filter((i) => i.id !== id))
  }, [])

  const clear = useCallback(() => {
    itemsRef.current.forEach((i) => closeDoc(i.file))
    setItems([])
  }, [])

  return { items, setItems, add, unlock, remove, clear, patch }
}
