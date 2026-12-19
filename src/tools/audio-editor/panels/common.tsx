import { Check as CheckIcon, Headphones, Square } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Field } from '../../../components/Form'
import { ProgressBar } from '../../../components/ProgressBar'
import { inputClass, primaryButton, secondaryButton, smallButton } from '../../../lib/formStyles'
import type { Clip, Span } from '../lib/clip'
import type { EditorApi } from '../useEditor'
import { actsOnText, busyReason } from './text'
import { ActionButton } from './Tip'

/** The line under a section's title saying what its buttons change */
export function ActsOn({
  clip,
  selection,
  whole,
}: {
  clip: Clip
  selection: Span | null
  /** Always the whole clip, whatever is selected */
  whole?: boolean
}) {
  return (
    <>
      Acts on:{' '}
      <span className="font-medium text-ink-2">
        {whole ? 'the whole clip' : actsOnText(clip, selection)}
      </span>
    </>
  )
}

/** A labelled drop-down of fixed choices */
export function SelectField<T extends string | number>({
  label,
  value,
  onChange,
  choices,
  help,
  hint,
}: {
  label: string
  value: T
  onChange: (v: T) => void
  choices: { id: T; label: string }[]
  help?: ReactNode
  hint?: ReactNode
}) {
  return (
    <Field label={label} help={help} hint={hint}>
      {(id) => (
        <select
          id={id}
          className={inputClass}
          value={String(value)}
          onChange={(e) => {
            const picked = choices.find((c) => String(c.id) === e.target.value)
            if (picked) onChange(picked.id)
          }}
        >
          {choices.map((c) => (
            <option key={String(c.id)} value={String(c.id)}>
              {c.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

/** Progress for a job one section started, with Cancel */
export function BusyLine({ editor, keys }: { editor: EditorApi; keys: string[] }) {
  const b = editor.busy
  if (!b || !keys.includes(b.key)) return null
  return (
    // Shown after a short delay, so quick jobs don't flash a bar
    <div className="flex animate-[boxy-fade-in_var(--dur)_ease-out_150ms_both] items-end gap-3 sm:col-span-2">
      <div className="min-w-0 flex-1" aria-live="polite">
        <ProgressBar
          label={b.note ?? `${b.label}…`}
          value={b.fraction === null ? undefined : b.fraction * 100}
        />
      </div>
      <button type="button" className={smallButton} onClick={editor.cancel}>
        <Square aria-hidden="true" className="size-4" />
        Cancel
      </button>
    </div>
  )
}

/**
 * Preview and Apply for an effect, with the progress line under them while
 * either works.
 */
export function EffectActions({
  editor,
  busyKey,
  applyLabel,
  onApply,
  onPreview,
  disabledReason,
  extra,
}: {
  editor: EditorApi
  busyKey: string
  applyLabel: string
  onApply: () => void
  onPreview?: () => void
  disabledReason?: string | null
  extra?: ReactNode
}) {
  const reason = busyReason(editor) ?? disabledReason ?? null
  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="flex flex-wrap gap-2">
        {onPreview && (
          <ActionButton
            icon={Headphones}
            label="Preview"
            tip={
              editor.state.selection
                ? 'Hear the selection with this change, without applying it'
                : 'Hear the first 15 seconds with this change, without applying it'
            }
            disabledReason={reason}
            onClick={onPreview}
            className={secondaryButton}
          />
        )}
        <ActionButton
          icon={CheckIcon}
          label={applyLabel}
          disabledReason={reason}
          onClick={onApply}
          className={primaryButton}
        />
        {extra}
      </div>
      <BusyLine editor={editor} keys={[busyKey]} />
    </div>
  )
}

/**
 * A small confirmation in place of the button that asked for it. Names what
 * will be lost; Cancel has focus, and Escape cancels.
 */
export function InlineConfirm({
  title,
  detail,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string
  detail: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => cancelRef.current?.focus(), [])
  return (
    <div
      role="alertdialog"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
      className="rounded-lg border border-danger-line bg-danger-soft px-3 py-2.5"
    >
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-0.5 text-sm text-ink-2">{detail}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button ref={cancelRef} type="button" className={smallButton} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={`${smallButton} border-danger-line text-danger hover:border-danger hover:bg-danger-soft`}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  )
}
