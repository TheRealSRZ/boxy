import type { LucideIcon } from 'lucide-react'
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { smallButton } from '../../../lib/formStyles'

const GAP = 6
const EDGE = 8

/**
 * A tooltip for a button: shown on hover and on keyboard focus, linked with
 * aria-describedby. Disabled buttons stay focusable (aria-disabled) so their
 * reason can still be read.
 */
function useTip() {
  const id = useId()
  const anchor = useRef<HTMLElement | null>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    function place() {
      const b = anchor.current?.getBoundingClientRect()
      const t = tip.current
      if (!b || !t) return
      const w = t.offsetWidth
      const h = t.offsetHeight
      const below = b.top - h - GAP < EDGE
      const left = Math.min(
        Math.max(EDGE, b.left + b.width / 2 - w / 2),
        window.innerWidth - w - EDGE,
      )
      setPos({ top: below ? b.bottom + GAP : b.top - h - GAP, left })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  const handlers = {
    onMouseEnter: () => setOpen(true),
    onMouseLeave: () => setOpen(false),
    onFocus: () => setOpen(true),
    onBlur: () => setOpen(false),
    onKeyDown: (e: { key: string }) => {
      if (e.key === 'Escape') setOpen(false)
    },
  }

  function render(content: ReactNode) {
    return createPortal(
      <div
        ref={tip}
        id={id}
        role="tooltip"
        hidden={!open}
        style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
        className="pointer-events-none fixed z-[60] w-max max-w-[min(18rem,calc(100vw-1rem))] rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs leading-normal text-ink-2 shadow-float"
      >
        {content}
      </div>,
      document.body,
    )
  }

  const setAnchor = useCallback((el: HTMLElement | null) => {
    anchor.current = el
  }, [])

  return { id, setAnchor, handlers, render }
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line bg-sunken px-1 py-px font-mono whitespace-nowrap text-[0.75rem] text-ink-2">
      {children}
    </kbd>
  )
}

/**
 * A button with an icon, a label and a tooltip. With `disabledReason` it
 * can't be used and the tooltip says why ("Select part of the sound first").
 */
export function ActionButton({
  icon: Icon,
  label,
  tip,
  shortcut,
  disabledReason,
  onClick,
  className = smallButton,
  busy,
  pressed,
  hideLabel,
  labelClass = '',
}: {
  icon?: LucideIcon
  label: string
  /** Longer description for the tooltip; defaults to the label */
  tip?: string
  /** Shown in the tooltip, e.g. "Ctrl+Z" */
  shortcut?: string
  disabledReason?: string | null
  onClick: () => void
  className?: string
  busy?: boolean
  pressed?: boolean
  /** Icon only (the label still names it for screen readers and in the tooltip) */
  hideLabel?: boolean
  /** Extra classes for the label, e.g. "max-sm:sr-only" to show only the icon on phones */
  labelClass?: string
}) {
  const t = useTip()
  const disabled = Boolean(disabledReason)
  return (
    <>
      <button
        ref={t.setAnchor}
        type="button"
        aria-disabled={disabled || undefined}
        aria-describedby={t.id}
        aria-busy={busy || undefined}
        aria-pressed={pressed}
        aria-label={hideLabel ? label : undefined}
        onClick={() => {
          if (!disabled) onClick()
        }}
        {...t.handlers}
        className={`${className} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
      >
        {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
        {!hideLabel && <span className={`truncate ${labelClass}`}>{label}</span>}
      </button>
      {t.render(
        disabledReason ? (
          disabledReason
        ) : (
          <span className="inline-flex items-center gap-1.5">
            {tip ?? label}
            {shortcut && <Kbd>{shortcut}</Kbd>}
          </span>
        ),
      )}
    </>
  )
}
