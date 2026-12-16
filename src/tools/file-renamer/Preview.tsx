import { ArrowRight, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { HelpTip } from '../../components/HelpTip'
import { ProgressBar } from '../../components/ProgressBar'
import type { Issue, RenameRow } from './logic'

const ISSUE_TEXT: Record<Issue, string> = {
  duplicate: 'Same name as another file',
  empty: 'Name is empty',
  'too-long': 'Name is too long',
}

const LIMIT = 500

/**
 * Before → after list. Sits in a sticky sidebar on wide screens, so it stays in
 * view while the rules are edited. `footer` holds the save button.
 */
export function Preview({
  rows,
  footer,
  reading,
}: {
  rows: RenameRow[]
  footer?: ReactNode
  /** Progress while hashes or photo dates are being read */
  reading?: { done: number; total: number } | null
}) {
  const changed = rows.filter((r) => r.changed).length
  const problems = rows.filter((r) => r.issues.length > 0).length
  const skipped = rows.filter((r) => r.skipped).length

  return (
    <section
      aria-labelledby="preview-heading"
      className="flex max-h-[32rem] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:max-h-[calc(100dvh-2rem)]"
    >
      <div className="border-b border-line px-4 py-3">
        <div className="flex items-center gap-1">
          <h2 id="preview-heading" className="text-lg font-semibold">
            Preview
          </h2>
          <HelpTip label="About the preview">
            Every rule is applied as you type. Nothing is renamed until you press the button at the
            bottom. Rows in red can't be saved yet; a note on each row says why.
          </HelpTip>
        </div>
        <p className="mt-1 flex flex-wrap gap-1.5 text-sm" aria-live="polite">
          <span className="rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent-text">
            {changed} of {rows.length} will change
          </span>
          {problems > 0 && (
            <span className="rounded-full bg-danger-soft px-2 py-0.5 font-medium text-danger">
              {problems} {problems === 1 ? 'needs' : 'need'} fixing
            </span>
          )}
          {skipped > 0 && (
            <span className="rounded-full bg-sunken px-2 py-0.5 text-ink-2">
              {skipped} left alone by the filter
            </span>
          )}
        </p>
        {reading && (
          <div className="mt-2">
            <ProgressBar
              label={`Reading file details ${reading.done} of ${reading.total}`}
              value={(reading.done / reading.total) * 100}
            />
          </div>
        )}
      </div>

      <ol className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {rows.slice(0, LIMIT).map((r, i) => (
          <li
            key={r.index}
            className={`flex gap-3 px-4 py-2.5 ${r.issues.length ? 'bg-danger-soft shadow-[inset_3px_0_0_var(--danger)]' : ''}`}
          >
            <span className="w-6 shrink-0 pt-0.5 text-right text-xs text-ink-3 tabular-nums">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 font-mono text-sm">
              <p className="truncate text-ink-3" title={r.original}>
                <span className="sr-only">From </span>
                {r.original}
              </p>
              {r.changed ? (
                <p className="flex items-center gap-1.5">
                  <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-accent-text" />
                  <span className="sr-only">to </span>
                  <span className="min-w-0 truncate font-medium" title={r.next}>
                    {r.next || '(empty)'}
                  </span>
                </p>
              ) : (
                <p className="font-sans text-xs text-ink-3">
                  {r.skipped ? 'Not matched by the filter' : 'No change'}
                </p>
              )}
              {r.deduped && (
                <p className="font-sans text-xs text-warn">Number added to avoid a clash</p>
              )}
              {r.issues.length > 0 && (
                <p className="mt-0.5 flex items-center gap-1 font-sans text-xs font-medium text-danger">
                  <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                  {r.issues.map((x) => ISSUE_TEXT[x]).join(' · ')}
                </p>
              )}
            </div>
          </li>
        ))}
        {rows.length > LIMIT && (
          <li className="px-4 py-2.5 text-xs text-ink-3">
            Showing the first {LIMIT}. All {rows.length} files will be renamed.
          </li>
        )}
      </ol>

      {footer && (
        <div className="space-y-2 border-t border-line bg-sunken/60 px-4 py-3">{footer}</div>
      )}
    </section>
  )
}
