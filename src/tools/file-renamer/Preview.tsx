import type { Issue, RenameRow } from './logic'

const ISSUE_TEXT: Record<Issue, string> = {
  duplicate: 'Same name as another file',
  empty: 'Name is empty',
  'too-long': 'Name is too long',
}

const LIMIT = 500

export function Preview({ rows }: { rows: RenameRow[] }) {
  if (rows.length === 0) return null
  const changed = rows.filter((r) => r.changed).length
  const problems = rows.filter((r) => r.issues.length > 0).length

  return (
    <section aria-labelledby="preview-heading">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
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
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-100 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th scope="col" className="w-10 px-3 py-2 font-medium">
                #
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Current name
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                New name
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rows.slice(0, LIMIT).map((r, i) => (
              <tr key={r.index} className={r.issues.length ? 'bg-red-50 dark:bg-red-950/30' : ''}>
                <td className="px-3 py-1.5 text-zinc-500 tabular-nums">{i + 1}</td>
                <td
                  className="max-w-0 truncate px-3 py-1.5 font-mono text-zinc-600 dark:text-zinc-400"
                  title={r.original}
                >
                  {r.original}
                </td>
                <td className="max-w-0 px-3 py-1.5">
                  <span
                    className={`block truncate font-mono ${r.changed ? 'font-medium' : 'text-zinc-500'}`}
                    title={r.next}
                  >
                    {r.next || '(empty)'}
                  </span>
                  {r.issues.length > 0 && (
                    <span className="block text-xs text-red-700 dark:text-red-400">
                      {r.issues.map((x) => ISSUE_TEXT[x]).join(' · ')}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > LIMIT && (
        <p className="mt-2 text-xs text-zinc-500">
          Showing the first {LIMIT}. All {rows.length} files will be renamed.
        </p>
      )}
    </section>
  )
}
