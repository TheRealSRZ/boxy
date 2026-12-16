import { useState, type InputHTMLAttributes } from 'react'
import { inputClass } from '../lib/formStyles'
import { useToast } from './toastContext'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number
  onChange: (v: number) => void
  /** Used when the box is left empty */
  fallback: number
  /** The setting's name, used in the message when a value is out of range */
  name: string
  min?: number
  max?: number
}

function clamp(n: number, min?: number, max?: number): number {
  if (min !== undefined && n < min) return min
  if (max !== undefined && n > max) return max
  return n
}

/**
 * A number box that lets people type freely, keeps the tool updated with the
 * nearest valid value, and on leaving the box fixes anything out of range with
 * a notification that says what changed.
 */
export function NumberInput({
  value,
  onChange,
  fallback,
  name,
  min,
  max,
  className,
  ...rest
}: Props) {
  const notify = useToast()
  const [draft, setDraft] = useState(String(value))
  const [shown, setShown] = useState(value)

  // A reset or a loaded preset changes the value from outside: show it
  if (shown !== value) {
    setShown(value)
    if (Number(draft) !== value || draft.trim() === '') setDraft(String(value))
  }

  const parsed = draft.trim() === '' ? NaN : Number(draft)
  const invalid = Number.isNaN(parsed) || clamp(parsed, min, max) !== parsed

  function range(): string {
    if (min !== undefined && max !== undefined) return `from ${min} to ${max}`
    if (min !== undefined) return `${min} or more`
    return `${max} or less`
  }

  return (
    <input
      {...rest}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      className={className ?? inputClass}
      value={draft}
      onChange={(e) => {
        const v = e.target.value
        setDraft(v)
        const n = v.trim() === '' ? NaN : Number(v)
        if (!Number.isNaN(n)) {
          const next = clamp(n, min, max)
          setShown(next)
          onChange(next)
        }
      }}
      onBlur={(e) => {
        rest.onBlur?.(e)
        if (Number.isNaN(parsed)) {
          setDraft(String(fallback))
          setShown(fallback)
          onChange(fallback)
          notify({
            kind: 'warning',
            id: `number-${name}`,
            title: `${name} needs a number`,
            detail: `It was empty or not a number, so it's back to ${fallback}.`,
          })
        } else if (invalid) {
          const fixed = clamp(parsed, min, max)
          setDraft(String(fixed))
          notify({
            kind: 'warning',
            id: `number-${name}`,
            title: `${name} must be ${range()}`,
            detail: `${parsed} is out of range, so it's set to ${fixed}.`,
          })
        }
      }}
    />
  )
}
