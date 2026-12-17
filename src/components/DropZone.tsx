import { Upload } from 'lucide-react'
import { useId, useRef, useState, type DragEvent } from 'react'
import { useToast } from './toastContext'

interface DropZoneProps {
  onFiles: (files: File[]) => void
  /** Same format as the input's accept attribute, e.g. "image/*,.pdf" */
  accept?: string
  multiple?: boolean
  /** Shown under the main line, e.g. "PNG, JPG or WebP" */
  hint?: string
  disabled?: boolean
  /** Smaller layout once files have been added */
  compact?: boolean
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

function listNames(files: File[]): string {
  const names = files.slice(0, 3).map((f) => f.name)
  return files.length > 3 ? `${names.join(', ')} and ${files.length - 3} more` : names.join(', ')
}

export function DropZone({
  onFiles,
  accept,
  multiple = true,
  hint,
  disabled,
  compact,
}: DropZoneProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const notify = useToast()

  function take(list: FileList | null) {
    if (!list || disabled) return
    const all = Array.from(list)
    const ok = all.filter((f) => matchesAccept(f, accept))
    const skipped = all.filter((f) => !matchesAccept(f, accept))
    if (skipped.length > 0)
      notify({
        kind: 'warning',
        title: `Skipped ${skipped.length} ${skipped.length === 1 ? 'file' : 'files'} this tool can't open`,
        detail: `${listNames(skipped)}.${hint ? ` It accepts ${hint}.` : ''}`,
      })
    if (!multiple && ok.length > 1)
      notify({
        kind: 'info',
        title: 'Only one file at a time',
        detail: `Using ${ok[0].name}.`,
      })
    if (ok.length > 0) onFiles(multiple ? ok : ok.slice(0, 1))
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    take(e.dataTransfer.files)
  }

  return (
    <label
      htmlFor={inputId}
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={[
        'flex cursor-pointer items-center rounded-xl border-2 border-dashed text-center',
        'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent',
        compact ? 'gap-3 px-4 py-3 text-left' : 'flex-col justify-center px-6 py-12',
        dragging
          ? 'border-accent bg-accent-soft'
          : 'border-input bg-surface hover:border-accent hover:bg-accent-soft',
        disabled ? 'pointer-events-none opacity-50' : '',
      ].join(' ')}
    >
      <span
        className={[
          'inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-text',
          compact ? 'size-9' : 'mb-3 size-12',
        ].join(' ')}
      >
        <Upload aria-hidden="true" className={compact ? 'size-4' : 'size-6'} />
      </span>
      <span className="min-w-0">
        <span className="block font-medium text-ink">
          {dragging ? (
            'Drop to add'
          ) : compact ? (
            multiple ? (
              'Add more files'
            ) : (
              'Choose another file'
            )
          ) : (
            <>
              Drop {multiple ? 'files' : 'a file'} here, or{' '}
              <span className="text-accent-text underline underline-offset-2">choose</span>
            </>
          )}
        </span>
        {hint && (
          <span className={`block text-sm text-ink-3 ${compact ? 'truncate' : 'mt-1'}`}>
            {hint}
          </span>
        )}
        {!compact && (
          <span className="mt-2 block text-xs text-ink-3">Files stay on your device.</span>
        )}
      </span>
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
  )
}
