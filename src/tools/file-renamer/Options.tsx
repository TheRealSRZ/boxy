import { useId, useRef, type ReactNode } from 'react'
import type {
  CaseMode,
  DateFormat,
  DateSource,
  ExtensionMode,
  RenameOptions,
  SortOrder,
} from './logic'

interface Props {
  options: RenameOptions
  onChange: (next: RenameOptions) => void
  regexError?: string
}

const input =
  'w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:border-zinc-700 dark:bg-zinc-900'

function Field({
  label,
  children,
  hint,
}: {
  label: string
  children: (id: string) => ReactNode
  hint?: string
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}

const TOKENS = [
  { token: '{name}', label: 'Name' },
  { token: '{n}', label: 'Number' },
  { token: '{date}', label: 'Date' },
  { token: '{ext}', label: 'Extension' },
]

export function Options({ options, onChange, regexError }: Props) {
  const patternRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof RenameOptions>(key: K, value: RenameOptions[K]) =>
    onChange({ ...options, [key]: value })
  const num = (v: string, fallback: number) =>
    v === '' || Number.isNaN(Number(v)) ? fallback : Number(v)

  function insertToken(token: string) {
    const el = patternRef.current
    const start = el?.selectionStart ?? options.pattern.length
    const end = el?.selectionEnd ?? options.pattern.length
    set('pattern', options.pattern.slice(0, start) + token + options.pattern.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  return (
    <div className="space-y-4">
      <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <legend className="px-1 text-sm font-semibold">New name</legend>
        <Field
          label="Pattern"
          hint="{name} is the current name (after find and replace). The extension is added for you."
        >
          {(id) => (
            <input
              id={id}
              ref={patternRef}
              className={`${input} font-mono`}
              value={options.pattern}
              onChange={(e) => set('pattern', e.target.value)}
              spellCheck={false}
            />
          )}
        </Field>
        <div className="mt-2 flex flex-wrap gap-2" aria-label="Insert a token">
          {TOKENS.map((t) => (
            <button
              key={t.token}
              type="button"
              onClick={() => insertToken(t.token)}
              className="rounded border border-zinc-300 px-2 py-0.5 font-mono text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              title={`Insert ${t.label.toLowerCase()}`}
            >
              {t.token}
            </button>
          ))}
        </div>
      </fieldset>

      <Section title="Find and replace">
        <Field label="Find">
          {(id) => (
            <input
              id={id}
              className={`${input} font-mono`}
              value={options.find}
              onChange={(e) => set('find', e.target.value)}
              spellCheck={false}
              aria-invalid={regexError ? true : undefined}
            />
          )}
        </Field>
        <Field label="Replace with">
          {(id) => (
            <input
              id={id}
              className={`${input} font-mono`}
              value={options.replace}
              onChange={(e) => set('replace', e.target.value)}
              spellCheck={false}
            />
          )}
        </Field>
        <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={options.matchCase}
              onChange={(e) => set('matchCase', e.target.checked)}
            />
            Match case
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={options.useRegex}
              onChange={(e) => set('useRegex', e.target.checked)}
            />
            Regular expression ($1 for groups)
          </label>
        </div>
        {regexError && (
          <p role="alert" className="text-sm text-red-700 sm:col-span-2 dark:text-red-400">
            That regular expression isn't valid: {regexError}
          </p>
        )}
      </Section>

      <Section title="Numbering and dates">
        <div className="grid grid-cols-3 gap-3 sm:col-span-2">
          <Field label="Start at">
            {(id) => (
              <input
                id={id}
                type="number"
                className={input}
                value={options.numberStart}
                onChange={(e) => set('numberStart', num(e.target.value, 1))}
              />
            )}
          </Field>
          <Field label="Step">
            {(id) => (
              <input
                id={id}
                type="number"
                className={input}
                value={options.numberStep}
                onChange={(e) => set('numberStep', num(e.target.value, 1))}
              />
            )}
          </Field>
          <Field label="Digits">
            {(id) => (
              <input
                id={id}
                type="number"
                min={1}
                max={10}
                className={input}
                value={options.numberPad}
                onChange={(e) => set('numberPad', num(e.target.value, 1))}
              />
            )}
          </Field>
        </div>
        <Field label="Number files in this order">
          {(id) => (
            <select
              id={id}
              className={input}
              value={options.sort}
              onChange={(e) => set('sort', e.target.value as SortOrder)}
            >
              <option value="added">As added</option>
              <option value="name">By name</option>
              <option value="modified">By date modified</option>
            </select>
          )}
        </Field>
        <Field label="Date for {date}">
          {(id) => (
            <div className="flex gap-2">
              <select
                id={id}
                className={input}
                value={options.dateSource}
                onChange={(e) => set('dateSource', e.target.value as DateSource)}
              >
                <option value="modified">File's date modified</option>
                <option value="today">Today</option>
              </select>
              <select
                aria-label="Date format"
                className={input}
                value={options.dateFormat}
                onChange={(e) => set('dateFormat', e.target.value as DateFormat)}
              >
                <option value="YYYY-MM-DD">2026-12-31</option>
                <option value="YYYYMMDD">20261231</option>
                <option value="DD-MM-YYYY">31-12-2026</option>
              </select>
            </div>
          )}
        </Field>
      </Section>

      <Section title="Case and extension">
        <Field label="Letter case">
          {(id) => (
            <select
              id={id}
              className={input}
              value={options.caseMode}
              onChange={(e) => set('caseMode', e.target.value as CaseMode)}
            >
              <option value="keep">Keep as is</option>
              <option value="lower">lowercase</option>
              <option value="upper">UPPERCASE</option>
              <option value="title">Title Case</option>
            </select>
          )}
        </Field>
        <Field label="Extension">
          {(id) => (
            <div className="flex gap-2">
              <select
                id={id}
                className={input}
                value={options.extensionMode}
                onChange={(e) => set('extensionMode', e.target.value as ExtensionMode)}
              >
                <option value="keep">Keep as is</option>
                <option value="lower">lowercase</option>
                <option value="upper">UPPERCASE</option>
                <option value="set">Change to…</option>
                <option value="remove">Remove</option>
              </select>
              {options.extensionMode === 'set' && (
                <input
                  aria-label="New extension"
                  placeholder="jpg"
                  className={`${input} font-mono`}
                  value={options.newExtension}
                  onChange={(e) => set('newExtension', e.target.value)}
                />
              )}
            </div>
          )}
        </Field>
      </Section>
    </div>
  )
}
