import { useId, type ReactNode } from 'react'
import { HelpTip } from './HelpTip'

/** A labelled control. `help` adds a "?" tooltip with extra information. */
export function Field({
  label,
  children,
  hint,
  help,
}: {
  label: string
  children: (id: string) => ReactNode
  hint?: ReactNode
  help?: ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex min-h-6 items-center gap-1">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {help && <HelpTip label={`More about ${stripValue(label)}`}>{help}</HelpTip>}
      </div>
      {children(id)}
      {hint && (
        <p id={hintId} className="mt-1.5 text-xs leading-snug text-ink-3">
          {hint}
        </p>
      )}
    </div>
  )
}

/** "Quality: 80" → "Quality", for the help button's name */
function stripValue(label: string): string {
  return label.replace(/:.*$/, '').trim()
}

/** Heading row shared by Section and other card-style fieldsets */
export function SectionHeading({
  title,
  description,
  help,
}: {
  title: string
  description?: ReactNode
  help?: ReactNode
}) {
  return (
    <>
      {/* float + w-full puts the legend inside the card like a normal heading */}
      <legend className="float-left mb-3 w-full">
        <span className="flex items-center gap-1">
          <span className="text-base font-semibold text-ink">{title}</span>
          {help && <HelpTip label={`More about ${title}`}>{help}</HelpTip>}
        </span>
        {description && (
          <span className="mt-0.5 block text-sm font-normal text-ink-3">{description}</span>
        )}
      </legend>
      <div className="clear-both" />
    </>
  )
}

export const cardClass = 'rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5'

export function Section({
  title,
  children,
  description,
  help,
}: {
  title: string
  children: ReactNode
  description?: ReactNode
  help?: ReactNode
}) {
  return (
    <fieldset className={cardClass}>
      <SectionHeading title={title} description={description} help={help} />
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}

export function Check({
  label,
  checked,
  onChange,
  help,
}: {
  label: ReactNode
  checked: boolean
  onChange: (v: boolean) => void
  help?: ReactNode
}) {
  return (
    <span className="inline-flex items-start gap-1">
      <label className="inline-flex cursor-pointer items-start gap-2.5 py-0.5 text-sm text-ink">
        <input
          type="checkbox"
          className="mt-0.5 shrink-0 cursor-pointer"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{label}</span>
      </label>
      {help && (
        <span className="-mt-0.5">
          <HelpTip label={`More about ${typeof label === 'string' ? label : 'this option'}`}>
            {help}
          </HelpTip>
        </span>
      )}
    </span>
  )
}
