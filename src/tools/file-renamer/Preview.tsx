import type { ReactNode } from 'react'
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
      className="flex max-h-[32rem] flex-col rounded-lg border border-zinc-200 bg-white lg:max-h-[calc(100dvh-10rem)] dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 id="preview-heading" className="font-semibold">
          Preview
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400" aria-live="polite">
          {changed} of {rows.length} will change
          {problems > 0 && (
            <span className="text-red-700 dark:text-red-400">
              {' '}
              · {problems} {problems === 1 ? 'needs' : 'need'} fixing
            </span>
          )}
          {skipped > 0 && <span> · {skipped} left alone by the filter</span>}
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

      <ol className="min-h-0 flex-1 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800">
        {rows.slice(0, LIMIT).map((r, i) => (
          <li
            key={r.index}
            className={`flex gap-3 px-4 py-2.5 ${r.issues.length ? 'bg-red-50 dark:bg-red-950/30' : ''}`}
          >
            <span className="w-6 shrink-0 pt-0.5 text-right text-xs text-zinc-400 tabular-nums">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 font-mono text-sm">
              <p className="truncate text-zinc-500" title={r.original}>
                <span className="sr-only">From </span>
                {r.original}
              </p>
              {r.changed ? (
                <p className="flex gap-1.5">
                  <span aria-hidden="true" className="text-blue-600 dark:text-blue-400">
                    →
                  </span>
                  <span className="sr-only">to </span>
                  <span className="min-w-0 truncate font-medium" title={r.next}>
                    {r.next || '(empty)'}
                  </span>
                </p>
              ) : (
                <p className="font-sans text-xs text-zinc-400">
                  {r.skipped ? 'Not matched by the filter' : 'No change'}
                </p>
              )}
              {r.deduped && (
                <p className="font-sans text-xs text-amber-700 dark:text-amber-400">
                  Number added to avoid a clash
                </p>
              )}
              {r.issues.length > 0 && (
                <p className="font-sans text-xs text-red-700 dark:text-red-400">
                  {r.issues.map((x) => ISSUE_TEXT[x]).join(' · ')}
                </p>
              )}
            </div>
          </li>
        ))}
        {rows.length > LIMIT && (
          <li className="px-4 py-2.5 text-xs text-zinc-500">
            Showing the first {LIMIT}. All {rows.length} files will be renamed.
          </li>
        )}
      </ol>

      {footer && (
        <div className="space-y-2 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
          {footer}
        </div>
      )}
    </section>
  )
}
