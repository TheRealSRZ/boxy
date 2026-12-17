import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

const iconButton =
  'inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-30'

/**
 * A list whose order can be changed by dragging the grip (mouse or touch), with
 * the arrow buttons, or with the arrow keys while the grip has focus.
 */
export function SortableList<T>({
  items,
  keyOf,
  nameOf,
  onMove,
  disabled = false,
  rowClass,
  children,
  actions,
}: {
  items: T[]
  keyOf: (item: T) => string | number
  /** Used in button names and announcements, e.g. the file name */
  nameOf: (item: T) => string
  onMove: (from: number, to: number) => void
  disabled?: boolean
  rowClass?: (item: T) => string
  children: (item: T, index: number) => ReactNode
  /** Buttons after the arrows, such as Remove */
  actions?: (item: T) => ReactNode
}) {
  const rows = useRef<(HTMLLIElement | null)[]>([])
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null)
  const [said, setSaid] = useState('')

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return
    onMove(from, to)
    setSaid(`Moved ${nameOf(items[from])} to position ${to + 1} of ${items.length}`)
  }

  function overIndex(y: number): number {
    let over = 0
    rows.current.slice(0, items.length).forEach((row, i) => {
      if (!row) return
      const r = row.getBoundingClientRect()
      if (y > r.top + r.height / 2) over = i
    })
    return over
  }

  function onDown(e: PointerEvent<HTMLButtonElement>, index: number) {
    if (disabled || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ from: index, over: index })
  }

  return (
    <>
      <ol className="divide-y divide-line">
        {items.map((item, i) => {
          const name = nameOf(item)
          const lifted = drag?.from === i
          const target = drag && drag.over === i && drag.from !== i
          return (
            <li
              key={keyOf(item)}
              ref={(el) => {
                rows.current[i] = el
              }}
              className={[
                'relative flex items-center gap-2 py-2.5 pr-3 pl-1.5',
                lifted ? 'opacity-50' : '',
                rowClass?.(item) ?? '',
              ].join(' ')}
            >
              {target && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-2 h-0.5 rounded-full bg-accent ${drag.over > drag.from ? 'bottom-0' : 'top-0'}`}
                />
              )}
              <button
                type="button"
                disabled={disabled || items.length < 2}
                aria-label={`Move ${name}. Drag, or use the up and down arrow keys.`}
                title="Drag to move"
                onPointerDown={(e) => onDown(e, i)}
                onPointerMove={(e) => drag && setDrag({ ...drag, over: overIndex(e.clientY) })}
                onPointerUp={() => {
                  if (drag) move(drag.from, drag.over)
                  setDrag(null)
                }}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                  e.preventDefault()
                  const to = e.key === 'ArrowUp' ? i - 1 : i + 1
                  move(i, to)
                  // Keep focus on the grip of the moved row
                  requestAnimationFrame(() =>
                    rows.current[Math.max(0, Math.min(items.length - 1, to))]
                      ?.querySelector('button')
                      ?.focus(),
                  )
                }}
                className="inline-flex h-10 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing disabled:cursor-default disabled:opacity-30"
              >
                <GripVertical aria-hidden="true" className="size-4" />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-3">{children(item, i)}</div>
              <span className="flex shrink-0 flex-col">
                <button
                  type="button"
                  className={iconButton}
                  disabled={disabled || i === 0}
                  onClick={() => move(i, i - 1)}
                  aria-label={`Move ${name} up`}
                  title="Move up"
                >
                  <ChevronUp aria-hidden="true" className="size-4" />
                </button>
                <button
                  type="button"
                  className={iconButton}
                  disabled={disabled || i === items.length - 1}
                  onClick={() => move(i, i + 1)}
                  aria-label={`Move ${name} down`}
                  title="Move down"
                >
                  <ChevronDown aria-hidden="true" className="size-4" />
                </button>
              </span>
              {actions?.(item)}
            </li>
          )
        })}
      </ol>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </>
  )
}
