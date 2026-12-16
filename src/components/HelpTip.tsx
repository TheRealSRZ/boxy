import { CircleHelp } from 'lucide-react'
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const GAP = 8
const EDGE = 8

/**
 * A small "?" button that shows extra information on hover, on keyboard focus
 * or on tap. The text is linked with aria-describedby, so screen readers read it
 * when the button gets focus. Escape closes it, and the pointer can move onto
 * the tooltip without it disappearing.
 */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const tipId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; below: boolean } | null>(null)

  const show = useCallback(() => {
    clearTimeout(hideTimer.current)
    setOpen(true)
  }, [])
  const hideSoon = useCallback(() => {
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      setOpen(false)
      setPinned(false)
    }, 120)
  }, [])
  const close = useCallback(() => {
    clearTimeout(hideTimer.current)
    setOpen(false)
    setPinned(false)
  }, [])

  // Place the tooltip above the button, or below when there's no room, inside the window
  useLayoutEffect(() => {
    if (!open) return
    function place() {
      const b = buttonRef.current?.getBoundingClientRect()
      const t = tipRef.current
      if (!b || !t) return
      const w = t.offsetWidth
      const h = t.offsetHeight
      const below = b.top - h - GAP < EDGE
      const left = Math.min(
        Math.max(EDGE, b.left + b.width / 2 - w / 2),
        window.innerWidth - w - EDGE,
      )
      setPos({ top: below ? b.bottom + GAP : b.top - h - GAP, left, below })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  // Tapping or clicking anywhere else closes a tooltip opened by a tap
  useLayoutEffect(() => {
    if (!pinned) return
    function onDown(e: PointerEvent) {
      const target = e.target as Node
      if (!buttonRef.current?.contains(target) && !tipRef.current?.contains(target)) close()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [pinned, close])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-describedby={tipId}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={() => !pinned && hideSoon()}
        onFocus={show}
        onBlur={close}
        onClick={() => {
          if (pinned) return close()
          clearTimeout(hideTimer.current)
          setPinned(true)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation()
            close()
          }
        }}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-accent-soft hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent aria-expanded:bg-accent-soft aria-expanded:text-accent-text"
      >
        <CircleHelp aria-hidden="true" className="size-4" />
      </button>
      {createPortal(
        <div
          ref={tipRef}
          id={tipId}
          role="tooltip"
          hidden={!open}
          onMouseEnter={show}
          onMouseLeave={() => !pinned && hideSoon()}
          style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
          className="fixed z-[60] w-max max-w-[min(20rem,calc(100vw-1rem))] animate-[boxy-fade-in_var(--dur-fast)_ease-out] rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-normal font-normal text-ink-2 shadow-float"
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  )
}
