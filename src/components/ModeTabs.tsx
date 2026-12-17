import type { LucideIcon } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'

export interface Mode<T extends string> {
  id: T
  label: string
  note: string
  icon: LucideIcon
  panel: () => ReactNode
}

/**
 * Several tools on one page, picked with big tabs. The chosen one is in the
 * address (?do=split), so it can be bookmarked. Tools stay open in the
 * background when switching, so files added to one aren't lost.
 */
export function ModeTabs<T extends string>({
  label,
  idPrefix,
  modes,
  columns = 'grid-cols-2 lg:grid-cols-4',
}: {
  label: string
  idPrefix: string
  modes: Mode<T>[]
  columns?: string
}) {
  const [params, setParams] = useSearchParams()
  const asked = params.get('do')
  const mode = modes.find((m) => m.id === asked)?.id ?? modes[0].id
  const [opened, setOpened] = useState<Set<T>>(() => new Set([mode]))
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})

  function choose(next: T, focus = false) {
    setParams(
      (p) => {
        p.set('do', next)
        return p
      },
      { replace: true },
    )
    setOpened((s) => (s.has(next) ? s : new Set([...s, next])))
    if (focus) refs.current[next]?.focus()
  }

  function onKey(e: KeyboardEvent) {
    const i = modes.findIndex((m) => m.id === mode)
    let to = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (i + 1) % modes.length
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (i - 1 + modes.length) % modes.length
    if (e.key === 'Home') to = 0
    if (e.key === 'End') to = modes.length - 1
    if (to < 0) return
    e.preventDefault()
    choose(modes[to].id, true)
  }

  return (
    <div className="space-y-8">
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKey}
        className={`grid gap-2 sm:gap-3 ${columns}`}
      >
        {modes.map((m) => {
          const on = m.id === mode
          const Icon = m.icon
          return (
            <button
              key={m.id}
              ref={(el) => {
                refs.current[m.id] = el
              }}
              type="button"
              role="tab"
              id={`${idPrefix}-mode-${m.id}`}
              aria-selected={on}
              aria-controls={`${idPrefix}-mode-panel-${m.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(m.id)}
              className={[
                'flex min-h-16 items-center gap-3 rounded-xl border p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-4',
                on
                  ? 'border-accent bg-accent-soft ring-1 ring-accent ring-inset'
                  : 'border-line bg-surface shadow-card hover:border-input hover:bg-hover',
              ].join(' ')}
            >
              <span
                className={`inline-flex size-10 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent-text'}`}
              >
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{m.label}</span>
                <span className="hidden text-sm text-ink-2 sm:block">{m.note}</span>
              </span>
            </button>
          )
        })}
      </div>
      {modes.map((m) => {
        const Panel = m.panel
        return (
          <div
            key={m.id}
            role="tabpanel"
            id={`${idPrefix}-mode-panel-${m.id}`}
            aria-labelledby={`${idPrefix}-mode-${m.id}`}
            hidden={m.id !== mode}
          >
            {(opened.has(m.id) || m.id === mode) && <Panel />}
          </div>
        )
      })}
    </div>
  )
}
