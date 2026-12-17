import { useState, type ReactNode } from 'react'
import { Field } from '../../components/Form'
import { inputClass } from '../../lib/formStyles'
import { parseTime } from './lib/time'

/** A time box like "1:30"; empty is allowed */
export function TimeField({
  label,
  value,
  onChange,
  placeholder,
  help,
  hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder: string
  help?: ReactNode
  hint?: ReactNode
}) {
  const parsed = parseTime(value)
  // Say what's wrong only after leaving the box; typing again hides it
  const [checked, setChecked] = useState(false)
  const error = checked && !parsed.ok ? parsed.error : null
  return (
    <Field label={label} help={help} hint={error ?? hint}>
      {(id) => (
        <input
          id={id}
          className={inputClass}
          value={value}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          onBlur={() => setChecked(true)}
          onChange={(e) => {
            setChecked(false)
            onChange(e.target.value)
          }}
        />
      )}
    </Field>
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
