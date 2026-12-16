import { useRef, type KeyboardEvent } from 'react'

export type SettingsTab = 'basic' | 'advanced'

/**
 * Basic / Advanced tabs used by every tool. The Advanced tab shows how many of
 * its settings are on, so they're never forgotten while on Basic.
 * Panels use the ids `${idPrefix}-panel-basic` and `${idPrefix}-panel-advanced`.
 */
export function SettingsTabs({
  tab,
  onChange,
  advancedCount,
  idPrefix,
}: {
  tab: SettingsTab
  onChange: (t: SettingsTab) => void
  advancedCount: number
  idPrefix: string
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const tabs = [
    { id: 'basic' as const, label: 'Basic' },
    {
      id: 'advanced' as const,
      label: 'Advanced',
      badge: advancedCount > 0 ? `${advancedCount} on` : undefined,
    },
  ]

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = tab === 'basic' ? 'advanced' : 'basic'
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label="Settings"
      onKeyDown={onKey}
      className="inline-flex w-full gap-1 rounded-xl border border-line bg-sunken p-1 sm:w-auto"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el
          }}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${t.id}`}
          aria-selected={tab === t.id}
          aria-controls={`${idPrefix}-panel-${t.id}`}
          tabIndex={tab === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={[
            'inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium sm:flex-none',
            tab === t.id
              ? 'bg-surface text-ink shadow-card ring-1 ring-line'
              : 'text-ink-2 hover:bg-hover hover:text-ink',
          ].join(' ')}
        >
          {t.label}
          {t.badge && (
            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-on-accent">
              {t.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
