import { useId, useRef, useState, type DragEvent } from 'react'

interface DropZoneProps {
  onFiles: (files: File[]) => void
  /** Same format as the input's accept attribute, e.g. "image/*,.pdf" */
  accept?: string
  multiple?: boolean
  /** Shown under the main line, e.g. "PNG, JPG or WebP" */
  hint?: string
  disabled?: boolean
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return accept
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) => {
      if (rule.startsWith('.')) return name.endsWith(rule)
      if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1))
      return type === rule
    })
}

export function DropZone({ onFiles, accept, multiple = true, hint, disabled }: DropZoneProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [rejected, setRejected] = useState(0)

  function take(list: FileList | null) {
    if (!list || disabled) return
    const all = Array.from(list)
    const ok = all.filter((f) => matchesAccept(f, accept))
    setRejected(all.length - ok.length)
    if (ok.length > 0) onFiles(multiple ? ok : ok.slice(0, 1))
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    take(e.dataTransfer.files)
  }

  return (
    <div>
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={[
          'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors',
          'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600',
          dragging
            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
            : 'border-zinc-300 hover:border-zinc-400 dark:border-zinc-700 dark:hover:border-zinc-600',
          disabled ? 'pointer-events-none opacity-50' : '',
        ].join(' ')}
      >
        <span className="font-medium">
          {dragging
            ? 'Drop to add'
            : `Drop ${multiple ? 'files' : 'a file'} here, or click to choose`}
        </span>
        {hint && <span className="mt-1 text-sm text-zinc-500">{hint}</span>}
        <span className="mt-2 text-xs text-zinc-500">Files stay on your device.</span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(e) => {
            take(e.target.files)
            // Let the same file be picked again after it's removed
            e.target.value = ''
          }}
        />
      </label>
      {rejected > 0 && (
        <p role="status" className="mt-2 text-sm text-amber-700 dark:text-amber-400">
          Skipped {rejected} {rejected === 1 ? 'file' : 'files'} this tool can't open.
          {hint ? ` It accepts ${hint}.` : ''}
        </p>
      )}
    </div>
  )
}
