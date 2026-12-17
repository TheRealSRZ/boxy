import { useState, type ReactNode } from 'react'
import { inputClass } from '../../../lib/formStyles'
import { formatBytes } from '../../../lib/format'
import { pagesOrAll } from '../../../lib/pages'
import { UnlockForm } from '../../../components/Controls'
import { PdfThumb } from '../../../components/PdfThumb'
import type { PdfItem } from './usePdfFiles'

/** Thumbnail, name and page count of a PDF in a list; a password box when it's locked */
export function PdfRowInfo({
  item,
  onUnlock,
  meta,
  rotate = 0,
}: {
  item: PdfItem
  onUnlock: (password: string) => void
  /** Replaces the page count line once the file is open */
  meta?: ReactNode
  rotate?: number
}) {
  return (
    <>
      <PdfThumb
        file={item.file}
        password={item.password}
        width={56}
        rotate={rotate}
        locked={item.state === 'locked'}
        waiting={item.state !== 'ready'}
        className="size-14 shrink-0 rounded-lg border border-line p-1"
      />
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-medium" title={item.file.name}>
          {item.file.name}
        </p>
        {item.state === 'reading' && (
          <p className="text-xs text-ink-3" role="status">
            Opening…
          </p>
        )}
        {item.state === 'error' && (
          <p className="mt-0.5 rounded-md bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
            {item.error}
          </p>
        )}
        {item.state === 'locked' && (
          <UnlockForm fileName={item.file.name} wrong={item.wrong} onUnlock={onUnlock} />
        )}
        {item.state === 'ready' &&
          (meta ?? (
            <p className="text-xs text-ink-2">
              {item.pages} {item.pages === 1 ? 'page' : 'pages'} · {formatBytes(item.file.size)}
            </p>
          ))}
      </div>
    </>
  )
}

/**
 * A box for "1-3, 5". Says what's wrong once the box is left, not while typing.
 * `pages` is how many pages the PDF has.
 */
export function PageListInput({
  id,
  value,
  onChange,
  pages,
  placeholder,
  describedBy,
}: {
  id: string
  value: string
  onChange: (v: string) => void
  pages: number
  placeholder?: string
  describedBy?: string
}) {
  const [left, setLeft] = useState(false)
  const result = pages > 0 ? pagesOrAll(value, pages) : []
  const error = typeof result === 'string' ? result : null
  const shownError = left && error
  return (
    <>
      <input
        id={id}
        className={`${inputClass} font-mono`}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        inputMode="text"
        autoComplete="off"
        aria-invalid={shownError ? true : undefined}
        aria-describedby={
          [describedBy, shownError ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
        }
        onChange={(e) => {
          onChange(e.target.value)
          // A fixed mistake clears at once; a new one waits for the box to be left
          if (typeof pagesOrAll(e.target.value, pages) !== 'string') setLeft(false)
        }}
        onBlur={() => setLeft(true)}
      />
      {shownError && (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </>
  )
}
