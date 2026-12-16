import { formatBytes } from '../lib/format'

interface FileListProps {
  files: File[]
  onRemove?: (index: number) => void
  onClear?: () => void
}

export function FileList({ files, onRemove, onClear }: FileListProps) {
  if (files.length === 0) return null
  const total = files.reduce((sum, f) => sum + f.size, 0)

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 text-sm dark:border-zinc-800">
        <span className="text-zinc-600 dark:text-zinc-400">
          {files.length} {files.length === 1 ? 'file' : 'files'} · {formatBytes(total)}
        </span>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="rounded px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Clear all
          </button>
        )}
      </div>
      <ul className="max-h-80 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800">
        {files.map((file, i) => (
          <li
            key={`${file.name}-${file.size}-${file.lastModified}-${i}`}
            className="flex items-center gap-3 px-4 py-2"
          >
            <span className="min-w-0 flex-1 truncate" title={file.name}>
              {file.name}
            </span>
            <span className="shrink-0 text-sm tabular-nums text-zinc-500">
              {formatBytes(file.size)}
            </span>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(i)}
                aria-label={`Remove ${file.name}`}
                title="Remove"
                className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="currentColor">
                  <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                </svg>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
