import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ToastContext, type Notify, type ToastInput, type ToastKind } from './toastContext'

interface ToastItem extends Required<Pick<ToastInput, 'kind' | 'title' | 'id' | 'duration'>> {
  detail?: ReactNode
  /** Bumped when a toast with the same id comes in again, to restart its timer */
  version: number
}

const DURATION: Record<ToastKind, number> = {
  error: 9000,
  warning: 7000,
  success: 4500,
  info: 5000,
}

const MAX = 3
let counter = 0

/**
 * Shows short pop-up messages in the corner. Anything that goes wrong (a file
 * that can't be opened, an invalid setting, clashing names) is reported here, so
 * the person notices it even when the related field is scrolled out of view.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const notify = useCallback<Notify>((t) => {
    const id = t.id ?? `toast-${++counter}`
    setItems((prev) => {
      const old = prev.find((p) => p.id === id)
      const item: ToastItem = {
        kind: t.kind,
        title: t.title,
        detail: t.detail,
        id,
        duration: t.duration ?? DURATION[t.kind],
        version: (old?.version ?? 0) + 1,
      }
      const rest = prev.filter((p) => p.id !== id)
      return [...rest, item].slice(-MAX)
    })
  }, [])

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((p) => p.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <section
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[24rem]"
      >
        <ol aria-live="polite" className="flex flex-col gap-2">
          {items.map((t) => (
            <Toast key={t.id} item={t} onDismiss={() => dismiss(t.id)} />
          ))}
        </ol>
      </section>
    </ToastContext.Provider>
  )
}

const STYLE: Record<
  ToastKind,
  { icon: typeof Info; bar: string; iconClass: string; label: string }
> = {
  error: { icon: CircleAlert, bar: 'border-l-danger', iconClass: 'text-danger', label: 'Error' },
  warning: { icon: TriangleAlert, bar: 'border-l-warn', iconClass: 'text-warn', label: 'Warning' },
  success: { icon: CircleCheck, bar: 'border-l-ok', iconClass: 'text-ok', label: 'Done' },
  info: { icon: Info, bar: 'border-l-accent', iconClass: 'text-accent-text', label: 'Note' },
}

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false)
  const remaining = useRef(item.duration)
  const style = STYLE[item.kind]
  const Icon = style.icon

  // A repeated toast starts its timer again
  useEffect(() => {
    remaining.current = item.duration
  }, [item.version, item.duration])

  // Count down only while the pointer or keyboard focus isn't on the toast
  useEffect(() => {
    if (paused) return
    const started = Date.now()
    const t = setTimeout(onDismiss, remaining.current)
    return () => {
      clearTimeout(t)
      remaining.current = Math.max(1500, remaining.current - (Date.now() - started))
    }
  }, [paused, onDismiss, item.version])

  return (
    <li
      role={item.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onDismiss()
      }}
      className={`pointer-events-auto flex animate-[boxy-toast-in_var(--dur)_var(--ease-out)] gap-3 rounded-xl border border-l-4 border-line bg-surface py-3 pr-2 pl-3.5 text-ink shadow-float ${style.bar}`}
    >
      <Icon aria-hidden="true" className={`mt-0.5 size-5 shrink-0 ${style.iconClass}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          <span className="sr-only">{style.label}: </span>
          {item.title}
        </p>
        {item.detail && <div className="mt-0.5 text-sm break-words text-ink-2">{item.detail}</div>}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="-mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </li>
  )
}
