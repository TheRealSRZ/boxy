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
      className="flex gap-1 border-b border-zinc-200 dark:border-zinc-800"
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
            '-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600',
            tab === t.id
              ? 'border-blue-600 text-zinc-900 dark:text-zinc-100'
              : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100',
          ].join(' ')}
        >
          {t.label}
          {t.badge && (
            <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800 dark:bg-blue-950 dark:text-blue-300">
              {t.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
