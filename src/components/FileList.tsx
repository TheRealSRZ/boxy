import { X } from 'lucide-react'
import { formatBytes } from '../lib/format'
import { textButton } from '../lib/formStyles'

interface FileListProps {
  files: File[]
  onRemove?: (index: number) => void
  onClear?: () => void
}

export function FileList({ files, onRemove, onClear }: FileListProps) {
  if (files.length === 0) return null
  const total = files.reduce((sum, f) => sum + f.size, 0)

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between border-b border-line px-4 py-2 text-sm">
        <span className="font-medium text-ink-2">
          {files.length} {files.length === 1 ? 'file' : 'files'} · {formatBytes(total)}
        </span>
        {onClear && (
          <button type="button" onClick={onClear} className={textButton}>
            Clear all
          </button>
        )}
      </div>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">
        {files.map((file, i) => (
          <li
            key={`${file.name}-${file.size}-${file.lastModified}-${i}`}
            className="flex items-center gap-3 py-1.5 pr-2 pl-4"
          >
            <span className="min-w-0 flex-1 truncate text-sm" title={file.name}>
              {file.name}
            </span>
            <span className="shrink-0 text-sm text-ink-3 tabular-nums">
              {formatBytes(file.size)}
            </span>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(i)}
                aria-label={`Remove ${file.name}`}
                title="Remove"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-danger-soft hover:text-danger"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
