import { RotateCcw, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { HelpTip } from '../../../components/HelpTip'
import { SettingsTabs, type SettingsTab } from '../../../components/SettingsTabs'
import { textButton } from '../../../lib/formStyles'

/** Settings on the left; the file list and the main button stay in view on the right */
export function Workspace({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-8">{main}</div>
      <aside className="lg:sticky lg:top-4">{side}</aside>
    </div>
  )
}

/** The Settings heading, Basic/Advanced tabs and the panel under them */
export function SettingsArea({
  idPrefix,
  tab,
  onTab,
  advancedCount,
  help,
  onReset,
  children,
}: {
  idPrefix: string
  tab: SettingsTab
  onTab: (t: SettingsTab) => void
  advancedCount: number
  help: ReactNode
  onReset: () => void
  children: ReactNode
}) {
  return (
    <section aria-labelledby={`${idPrefix}-settings-heading`} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <h2 id={`${idPrefix}-settings-heading`} className="text-xl font-semibold">
            Settings
          </h2>
          <HelpTip label="About Basic and Advanced settings">{help}</HelpTip>
        </div>
        <button type="button" onClick={onReset} className={textButton}>
          <RotateCcw aria-hidden="true" className="size-4" />
          Reset settings
        </button>
      </div>
      <SettingsTabs tab={tab} onChange={onTab} advancedCount={advancedCount} idPrefix={idPrefix} />
      <div
        role="tabpanel"
        id={`${idPrefix}-panel-${tab}`}
        aria-labelledby={`${idPrefix}-tab-${tab}`}
        tabIndex={0}
        className="space-y-4 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
      >
        {children}
      </div>
    </section>
  )
}

/** The card on the right: heading, files, then the main action */
export function SidePanel({
  id,
  title,
  help,
  onClear,
  busy,
  top,
  children,
  footer,
}: {
  id: string
  title: string
  help: ReactNode
  onClear?: () => void
  busy?: boolean
  top?: ReactNode
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex max-h-[44rem] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:max-h-[calc(100dvh-2rem)]"
    >
      <div className="space-y-3 border-b border-line px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <h2 id={`${id}-heading`} className="truncate text-lg font-semibold">
              {title}
            </h2>
            <HelpTip label="About this list">{help}</HelpTip>
          </div>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              disabled={busy}
              className={`${textButton} shrink-0 hover:bg-danger-soft hover:text-danger`}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Clear all
            </button>
          )}
        </div>
        {top}
      </div>
      <div className="min-h-24 flex-1 overflow-y-auto">{children}</div>
      <div className="space-y-3 border-t border-line bg-sunken/60 px-4 py-3">
        {footer}
        <p className="text-xs text-ink-3">
          Everything happens on your device. Your originals aren't changed.
        </p>
      </div>
    </section>
  )
}

/** "Settings changed since…" note above the main button */
export function StaleNote({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-ink"
    >
      {children}
    </p>
  )
}
