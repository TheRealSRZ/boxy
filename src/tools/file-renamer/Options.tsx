import { useRef } from 'react'
import type {
  CaseMode,
  DateFormat,
  DateSource,
  ExtensionMode,
  RenameOptions,
  SortOrder,
} from './logic'
import { chipButton, inputClass } from '../../lib/formStyles'
import { cardClass, Check, Field, Section, SectionHeading } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'

interface Props {
  options: RenameOptions
  onChange: (next: RenameOptions) => void
  regexError?: string
}

const input = inputClass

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
      <fieldset className={cardClass}>
        <SectionHeading title="New name" />
        <Field
          label="Pattern"
          hint="{name} is the current name (after find and replace). The extension is added for you."
          help={
            <>
              Type any text and mix in tokens. <code className="font-mono">{'{n}'}</code> counts up
              from "Start at", <code className="font-mono">{'{date}'}</code> uses the date you pick
              below. For example <code className="font-mono">Trip {'{n}'}</code> gives Trip 1, Trip
              2… Advanced has more tokens, like {'{time}'}, {'{size}'} and {'{folder}'}.
            </>
          }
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
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Insert a token"
        >
          <span className="text-sm text-ink-3">Insert:</span>
          {TOKENS.map((t) => (
            <button
              key={t.token}
              type="button"
              onClick={() => insertToken(t.token)}
              className={chipButton}
              aria-label={`Insert ${t.label.toLowerCase()} ${t.token}`}
              title={`Insert ${t.label.toLowerCase()}`}
            >
              {t.token}
            </button>
          ))}
        </div>
      </fieldset>

      <Section
        title="Find and replace"
        help="Runs on the current name, before the pattern. Leave Find empty to skip it. Every match is replaced, not just the first."
      >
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
        <div className="flex flex-wrap gap-x-6 gap-y-2 sm:col-span-2">
          <Check
            label="Match case"
            checked={options.matchCase}
            onChange={(v) => set('matchCase', v)}
          />
          <Check
            label="Regular expression ($1 for groups)"
            checked={options.useRegex}
            onChange={(v) => set('useRegex', v)}
            help={
              <>
                Treats Find as a pattern. <code className="font-mono">\d+</code> matches any number,{' '}
                <code className="font-mono">^</code> the start of the name and{' '}
                <code className="font-mono">$</code> the end. Wrap part in brackets and use $1 in
                Replace with to keep it, e.g. find <code className="font-mono">(\d+)</code>, replace
                with <code className="font-mono">#$1</code>.
              </>
            }
          />
        </div>
        {regexError && (
          <p role="alert" className="text-sm text-danger sm:col-span-2">
            That regular expression isn't valid: {regexError}
          </p>
        )}
      </Section>

      <Section title="Numbering and dates" description="Used by {n} and {date} in the pattern.">
        <div className="grid grid-cols-3 gap-3 sm:col-span-2">
          <Field label="Start at">
            {(id) => (
              <NumberInput
                id={id}
                name="Start at"
                fallback={1}
                value={options.numberStart}
                onChange={(v) => set('numberStart', v)}
              />
            )}
          </Field>
          <Field label="Step" help="How much {n} goes up for each file. 2 gives 1, 3, 5…">
            {(id) => (
              <NumberInput
                id={id}
                name="Step"
                fallback={1}
                value={options.numberStep}
                onChange={(v) => set('numberStep', v)}
              />
            )}
          </Field>
          <Field
            label="Digits"
            help="Pads numbers with zeros so they sort correctly: 3 digits gives 001, 002 … 010. Most file browsers would otherwise put 10 before 2."
          >
            {(id) => (
              <NumberInput
                id={id}
                name="Digits"
                fallback={1}
                min={1}
                max={10}
                value={options.numberPad}
                onChange={(v) => set('numberPad', v)}
              />
            )}
          </Field>
        </div>
        <Field
          label="Number files in this order"
          help="Decides which file gets 1, which gets 2, and so on. Date modified is handy for photos copied from a phone."
        >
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
        <Field
          label="Date for {date}"
          help="Date modified is when the file was last saved. To use the date a photo was taken, turn on the EXIF option under Advanced."
        >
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
        <Field
          label="Extension"
          help="The part after the last dot, like jpg. Changing it doesn't convert the file: a PNG renamed to .jpg is still a PNG inside, and some apps may refuse it."
        >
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
