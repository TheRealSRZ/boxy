import { Eye, EyeOff, KeyRound, Trash2 } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Field, Section } from './Form'
import { HelpTip } from './HelpTip'
import { chipButton, choiceClass, inputClass, smallButton } from '../lib/formStyles'
import type { DocInfo } from '../lib/pdfDoc'

export interface Choice<T extends string | number> {
  id: T
  label: string
  note?: string
  /** Shown instead of the note, and the choice can't be picked */
  unavailable?: string
}

/** Radio buttons drawn as cards, like the image converter's format picker */
export function Choices<T extends string | number>({
  label,
  name,
  value,
  onChange,
  choices,
  columns = 'grid-cols-2 sm:grid-cols-3',
  help,
}: {
  /** Read by screen readers; shown when `help` is given */
  label: string
  name: string
  value: T
  onChange: (v: T) => void
  choices: Choice<T>[]
  columns?: string
  help?: ReactNode
}) {
  const headingId = useId()
  return (
    <div className="min-w-0 sm:col-span-2">
      {help && (
        <div className="mb-1.5 flex min-h-6 items-center gap-1">
          <span id={headingId} className="text-sm font-medium text-ink">
            {label}
          </span>
          <HelpTip label={`More about ${label}`}>{help}</HelpTip>
        </div>
      )}
      <div
        role="radiogroup"
        aria-label={help ? undefined : label}
        aria-labelledby={help ? headingId : undefined}
        className={`grid gap-2 ${columns}`}
      >
        {choices.map((c) => {
          const on = value === c.id
          return (
            <label
              key={String(c.id)}
              className={choiceClass(on, c.unavailable ? 'cursor-not-allowed opacity-50' : '')}
            >
              <input
                type="radio"
                name={name}
                className="sr-only"
                checked={on}
                disabled={Boolean(c.unavailable)}
                onChange={() => onChange(c.id)}
              />
              <span className="font-semibold">{c.label}</span>
              {(c.unavailable || c.note) && (
                <span className="text-xs text-ink-2">{c.unavailable ?? c.note}</span>
              )}
            </label>
          )
        })}
      </div>
    </div>
  )
}

/** A file name box with the extension shown after it */
export function FileNameField({
  value,
  onChange,
  ext = '.pdf',
  label = 'File name',
  help,
  hint,
}: {
  value: string
  onChange: (v: string) => void
  ext?: string
  label?: string
  help?: ReactNode
  hint?: ReactNode
}) {
  return (
    <Field label={label} help={help} hint={hint}>
      {(id) => (
        <div className="flex items-stretch">
          <input
            id={id}
            className={`${inputClass} rounded-r-none`}
            value={value}
            spellCheck={false}
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="inline-flex items-center rounded-r-lg border border-l-0 border-input bg-sunken px-3 text-sm text-ink-2">
            {ext}
          </span>
        </div>
      )}
    </Field>
  )
}

/** A name pattern box with buttons that insert {tokens} where the cursor is */
export function PatternField({
  value,
  onChange,
  tokens,
  help,
  hint,
}: {
  value: string
  onChange: (v: string) => void
  tokens: { token: string; label: string }[]
  help: ReactNode
  hint: ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  function insert(token: string) {
    const el = ref.current
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    onChange(value.slice(0, start) + token + value.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }
  return (
    <div className="sm:col-span-2">
      <Field label="File names" help={help} hint={hint}>
        {(id) => (
          <input
            id={id}
            ref={ref}
            className={`${inputClass} font-mono`}
            value={value}
            spellCheck={false}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </Field>
      <div
        className="mt-3 flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Insert a token"
      >
        <span className="text-sm text-ink-3">Insert:</span>
        {tokens.map((t) => (
          <button
            key={t.token}
            type="button"
            onClick={() => insert(t.token)}
            className={chipButton}
            aria-label={`Insert ${t.label} ${t.token}`}
            title={`Insert ${t.label}`}
          >
            {t.token}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A password box with a show/hide button */
export function PasswordInput({
  id,
  value,
  onChange,
  invalid,
  autoComplete = 'new-password',
  placeholder,
}: {
  id: string
  value: string
  onChange: (v: string) => void
  invalid?: boolean
  autoComplete?: string
  placeholder?: string
}) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input
        id={id}
        type={shown ? 'text' : 'password'}
        className={`${inputClass} pr-11`}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        spellCheck={false}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        title={shown ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        {shown ? (
          <EyeOff aria-hidden="true" className="size-4" />
        ) : (
          <Eye aria-hidden="true" className="size-4" />
        )}
      </button>
    </div>
  )
}

/** Shown in a file's row while it needs a password */
export function UnlockForm({
  fileName,
  wrong,
  busy,
  onUnlock,
  what = 'PDF',
}: {
  fileName: string
  wrong?: boolean
  busy?: boolean
  onUnlock: (password: string) => void
  /** What needs the password, e.g. "document" */
  what?: string
}) {
  const [password, setPassword] = useState('')
  const id = useId()
  return (
    <form
      className="mt-1.5 space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (password) onUnlock(password)
      }}
    >
      <label htmlFor={id} className="block text-xs font-medium text-warn">
        {wrong ? "That password isn't right. Try again:" : `This ${what} needs its password:`}
      </label>
      <div className="flex flex-wrap gap-1.5">
        <div className="min-w-32 flex-1">
          <PasswordInput
            id={id}
            value={password}
            onChange={setPassword}
            invalid={wrong}
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className={`${smallButton} min-h-10 shrink-0`}
          disabled={!password || busy}
          aria-label={`Unlock ${fileName}`}
        >
          <KeyRound aria-hidden="true" className="size-4" />
          Unlock
        </button>
      </div>
    </form>
  )
}

/** Title, author, subject and keywords saved inside the new PDF */
export function DocDetailsSection({
  info,
  onChange,
}: {
  info: DocInfo
  onChange: (info: DocInfo) => void
}) {
  const set = (key: keyof DocInfo) => (e: { target: { value: string } }) =>
    onChange({ ...info, [key]: e.target.value })
  return (
    <Section
      title="Document details"
      description="Shown in a PDF reader's properties and in search results."
      help="Leave a box empty to skip it. The title also shows in the reader's title bar instead of the file name."
    >
      {(
        [
          ['title', 'Title', 'e.g. Annual report 2026'],
          ['author', 'Author', 'e.g. Sam Lee'],
          ['subject', 'Subject', ''],
          ['keywords', 'Keywords', 'e.g. finance, 2026'],
        ] as const
      ).map(([key, label, example]) => (
        <Field
          key={key}
          label={label}
          hint={key === 'keywords' ? 'Separate keywords with commas.' : undefined}
        >
          {(id) => (
            <input
              id={id}
              className={inputClass}
              value={info[key]}
              placeholder={example}
              onChange={set(key)}
            />
          )}
        </Field>
      ))}
    </Section>
  )
}

/** A password needed to open the new PDF */
export function ProtectSection({
  password,
  onChange,
  what = 'the new PDF',
}: {
  password: string
  onChange: (password: string) => void
  what?: string
}) {
  return (
    <Section
      title="Password"
      description={`Ask for a password before ${what} opens.`}
      help="Uses AES-256, which Adobe Reader, Chrome, Edge, macOS Preview and most phone apps open. The password isn't saved in presets. If you forget it, the file can't be opened, so keep it somewhere safe."
    >
      <Field
        label="Password to open"
        hint={password ? 'Anyone opening the file will need it.' : 'Leave empty for no password.'}
      >
        {(id) => <PasswordInput id={id} value={password} onChange={onChange} />}
      </Field>
    </Section>
  )
}

/** The bin button at the end of a file row */
export function RemoveButton({
  name,
  onClick,
  disabled,
}: {
  name: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-danger-soft hover:text-danger disabled:opacity-50"
      onClick={onClick}
      disabled={disabled}
      title="Remove"
      aria-label={`Remove ${name}`}
    >
      <Trash2 aria-hidden="true" className="size-4" />
    </button>
  )
}
