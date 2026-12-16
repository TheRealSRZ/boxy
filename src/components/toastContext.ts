import { createContext, useContext, useMemo, type ReactNode } from 'react'

export type ToastKind = 'error' | 'warning' | 'success' | 'info'

export interface ToastInput {
  kind: ToastKind
  title: string
  /** A second line with the details or how to fix it */
  detail?: ReactNode
  /** A toast with the same id replaces the old one instead of stacking */
  id?: string
  /** Milliseconds on screen. Errors stay a little longer by default. */
  duration?: number
}

export type Notify = (t: ToastInput) => void

export const ToastContext = createContext<Notify | null>(null)

/** `const notify = useToast(); notify({ kind: 'error', title: '…' })` */
export function useToast(): Notify {
  const ctx = useContext(ToastContext)
  // Outside the provider (unit tests, dev pages) toasts are simply dropped
  return useMemo(() => ctx ?? (() => {}), [ctx])
}
