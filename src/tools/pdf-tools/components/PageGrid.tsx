import { Check, X } from 'lucide-react'
import { memo } from 'react'
import { PdfThumb } from '../../../components/PdfThumb'

/**
 * Every page of a PDF as a thumbnail. Shows which file each page goes to; when
 * `onToggle` is given, pressing a page picks or unpicks it.
 */
export const PageGrid = memo(function PageGrid({
  file,
  password,
  count,
  partOf,
  picked,
  removing,
  onToggle,
}: {
  file: File
  password?: string
  count: number
  /** Which new file (from 1) each page goes into, or 0 for none */
  partOf: number[]
  picked?: Set<number>
  /** Picked pages are being removed rather than kept */
  removing?: boolean
  onToggle?: (page: number) => void
}) {
  return (
    <ol className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-3">
      {Array.from({ length: count }, (_, i) => {
        const part = partOf[i] ?? 0
        const on = picked?.has(i) ?? false
        const out = onToggle ? (removing ? on : !on) : part === 0
        const thumb = (
          <>
            <span className="relative block">
              <PdfThumb
                file={file}
                password={password}
                page={i + 1}
                width={104}
                className={`aspect-[3/4] w-full rounded-md border p-1.5 ${
                  on && onToggle
                    ? removing
                      ? 'border-danger ring-2 ring-danger'
                      : 'border-accent ring-2 ring-accent'
                    : 'border-line'
                } ${out ? 'opacity-45' : ''}`}
              />
              {onToggle && on && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full text-on-accent shadow-card ${removing ? 'bg-danger' : 'bg-accent'}`}
                >
                  {removing ? <X className="size-4" /> : <Check className="size-4" />}
                </span>
              )}
            </span>
            <span className="mt-1.5 flex items-center justify-between gap-1 text-xs">
              <span className="font-medium text-ink">Page {i + 1}</span>
              {!onToggle && part > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-medium ${part % 2 ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-ink-2 ring-1 ring-line'}`}
                >
                  File {part}
                </span>
              )}
            </span>
          </>
        )
        return (
          <li key={i}>
            {onToggle ? (
              <button
                type="button"
                aria-pressed={on}
                aria-label={`Page ${i + 1}`}
                onClick={() => onToggle(i)}
                className="block w-full rounded-lg p-1 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
              >
                {thumb}
              </button>
            ) : (
              <div className="p-1">{thumb}</div>
            )}
          </li>
        )
      })}
    </ol>
  )
})
