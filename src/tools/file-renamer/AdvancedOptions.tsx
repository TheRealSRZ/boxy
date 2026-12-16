import { useState } from 'react'
import { downloadBlob } from '../../lib/download'
import {
  DEFAULT_ADVANCED,
  DEFAULT_RULE,
  TOKEN_HELP,
  toCsv,
  type AdvancedOptions as Adv,
  type AdvancedSort,
  type NamingStyle,
  type NumberStyle,
  type RenameOptions,
  type RenameRow,
  type SeparatorStyle,
} from './logic'
import { deletePreset, loadPresets, savePreset, type Preset } from './presets'
import { inputClass, num, smallButton } from './styles'
import { Check, Field, Section } from './ui'

interface Props {
  options: RenameOptions
  onChange: (next: RenameOptions) => void
  rows: RenameRow[]
  /** Folder mode: {folder} has a value */
  inFolder: boolean
}

export function AdvancedOptions({ options, onChange, rows, inFolder }: Props) {
  const adv = options.advanced
  const set = <K extends keyof Adv>(key: K, value: Adv[K]) =>
    onChange({ ...options, advanced: { ...adv, [key]: value } })
  const mono = `${inputClass} font-mono`

  function addToken(token: string) {
    onChange({ ...options, pattern: options.pattern + token })
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onChange({ ...options, advanced: DEFAULT_ADVANCED })}
          className="text-sm text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          Reset advanced
        </button>
      </div>

      <Section
        title="Which files"
        description="Rename only some of the files. The rest keep their names."
      >
        <Field
          label="Only files matching"
          hint={
            adv.filterMode === 'glob'
              ? '* = anything, ? = one character. Separate patterns with ; like *.jpg; *.png'
              : 'A regular expression tested against the full name, case-insensitive'
          }
        >
          {(id) => (
            <input
              id={id}
              className={mono}
              value={adv.filter}
              placeholder={adv.filterMode === 'glob' ? '*.jpg; *.png' : '^IMG_\\d+'}
              onChange={(e) => set('filter', e.target.value)}
              spellCheck={false}
            />
          )}
        </Field>
        <div className="flex flex-col gap-2 sm:pt-6">
          <Check
            label="Use a regular expression"
            checked={adv.filterMode === 'regex'}
            onChange={(v) => set('filterMode', v ? 'regex' : 'glob')}
          />
          <Check
            label="Rename files that don't match instead"
            checked={adv.filterInvert}
            onChange={(v) => set('filterInvert', v)}
          />
        </div>
      </Section>

      <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <legend className="px-1 text-sm font-semibold">More find and replace rules</legend>
        <p className="-mt-1 mb-3 text-xs text-zinc-500">
          Run in order after the basic find and replace.
        </p>
        <ol className="space-y-3">
          {adv.rules.map((rule, i) => {
            const update = (patch: Partial<typeof rule>) =>
              set(
                'rules',
                adv.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)),
              )
            return (
              <li
                key={i}
                className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800"
                aria-label={`Rule ${i + 1}`}
              >
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input
                    aria-label={`Rule ${i + 1}: find`}
                    placeholder="Find"
                    className={mono}
                    value={rule.find}
                    onChange={(e) => update({ find: e.target.value })}
                    spellCheck={false}
                  />
                  <input
                    aria-label={`Rule ${i + 1}: replace with`}
                    placeholder="Replace with"
                    className={mono}
                    value={rule.replace}
                    onChange={(e) => update({ replace: e.target.value })}
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() =>
                      set(
                        'rules',
                        adv.rules.filter((_, j) => j !== i),
                      )
                    }
                    aria-label={`Remove rule ${i + 1}`}
                  >
                    Remove
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-4">
                  <Check
                    label="Match case"
                    checked={rule.matchCase}
                    onChange={(v) => update({ matchCase: v })}
                  />
                  <Check
                    label="Regular expression"
                    checked={rule.regex}
                    onChange={(v) => update({ regex: v })}
                  />
                  <Check
                    label="First match only"
                    checked={rule.firstOnly}
                    onChange={(v) => update({ firstOnly: v })}
                  />
                </div>
              </li>
            )
          })}
        </ol>
        <button
          type="button"
          className={`${smallButton} mt-3`}
          onClick={() => set('rules', [...adv.rules, { ...DEFAULT_RULE }])}
        >
          Add rule
        </button>
      </fieldset>

      <Section
        title="Remove and insert"
        description="Counted in characters of the name, without the extension."
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Remove from start">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                className={inputClass}
                value={adv.removeFirst}
                onChange={(e) => set('removeFirst', Math.max(0, num(e.target.value, 0)))}
              />
            )}
          </Field>
          <Field label="Remove from end">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                className={inputClass}
                value={adv.removeLast}
                onChange={(e) => set('removeLast', Math.max(0, num(e.target.value, 0)))}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Remove starting at" hint="0 = off">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                className={inputClass}
                value={adv.removeFrom}
                onChange={(e) => set('removeFrom', Math.max(0, num(e.target.value, 0)))}
              />
            )}
          </Field>
          <Field label="How many">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                className={inputClass}
                value={adv.removeCount}
                onChange={(e) => set('removeCount', Math.max(0, num(e.target.value, 0)))}
              />
            )}
          </Field>
        </div>
        <Field label="Insert text">
          {(id) => (
            <input
              id={id}
              className={mono}
              value={adv.insertText}
              onChange={(e) => set('insertText', e.target.value)}
              spellCheck={false}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Counting from">
            {(id) => (
              <select
                id={id}
                className={inputClass}
                value={adv.insertFrom}
                onChange={(e) => set('insertFrom', e.target.value as 'start' | 'end')}
              >
                <option value="start">Start</option>
                <option value="end">End</option>
              </select>
            )}
          </Field>
          <Field label="After characters">
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                className={inputClass}
                value={adv.insertOffset}
                onChange={(e) => set('insertOffset', Math.max(0, num(e.target.value, 0)))}
              />
            )}
          </Field>
        </div>
      </Section>

      <Section title="Clean up">
        <div className="flex flex-col gap-2 sm:col-span-2 sm:grid sm:grid-cols-2">
          <Check
            label="Remove text in (), [] and {}"
            checked={adv.stripBrackets}
            onChange={(v) => set('stripBrackets', v)}
          />
          <Check
            label="Replace accents (é → e, ß → ss)"
            checked={adv.transliterate}
            onChange={(v) => set('transliterate', v)}
          />
          <Check
            label="Remove digits"
            checked={adv.removeDigits}
            onChange={(v) => set('removeDigits', v)}
          />
          <Check
            label="Remove symbols and emoji"
            checked={adv.removeSymbols}
            onChange={(v) => set('removeSymbols', v)}
          />
          <Check
            label="Tidy spaces (collapse and trim)"
            checked={adv.trimSpaces}
            onChange={(v) => set('trimSpaces', v)}
          />
        </div>
        <Field label="Word separators" hint="Spaces, _ - and . between words">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={adv.separator}
              onChange={(e) => set('separator', e.target.value as SeparatorStyle)}
            >
              <option value="keep">Keep as is</option>
              <option value="space">Space</option>
              <option value="underscore">Underscore _</option>
              <option value="hyphen">Hyphen -</option>
              <option value="dot">Dot .</option>
              <option value="none">Remove</option>
            </select>
          )}
        </Field>
        <Field label="Pad numbers in the name" hint="ep1 → ep01 with 2 digits. 0 = off">
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              max={10}
              className={inputClass}
              value={adv.padNumbersTo}
              onChange={(e) =>
                set('padNumbersTo', Math.max(0, Math.min(10, num(e.target.value, 0))))
              }
            />
          )}
        </Field>
        <Field label="Naming style" hint="Applied to the whole new name, after the pattern">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={adv.namingStyle}
              onChange={(e) => set('namingStyle', e.target.value as NamingStyle)}
            >
              <option value="none">None</option>
              <option value="sentence">Sentence case</option>
              <option value="snake">snake_case</option>
              <option value="kebab">kebab-case</option>
              <option value="camel">camelCase</option>
              <option value="pascal">PascalCase</option>
              <option value="dot">dot.case</option>
            </select>
          )}
        </Field>
      </Section>

      <Section title="Numbering and order">
        <Field label="Number style for {n}">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={adv.numberStyle}
              onChange={(e) => set('numberStyle', e.target.value as NumberStyle)}
            >
              <option value="decimal">1, 2, 3 (uses Digits)</option>
              <option value="lower">a, b, c … aa</option>
              <option value="upper">A, B, C … AA</option>
              <option value="roman">I, II, III</option>
            </select>
          )}
        </Field>
        <Field label="Sort by">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={adv.sortBy}
              onChange={(e) => set('sortBy', e.target.value as AdvancedSort)}
            >
              <option value="basic">Basic setting</option>
              <option value="size">Size</option>
              <option value="extension">Extension</option>
            </select>
          )}
        </Field>
        <Check
          label="Reverse the order"
          checked={adv.sortDescending}
          onChange={(v) => set('sortDescending', v)}
        />
        <Check
          label="Number each file type separately (jpg 1, 2… png 1, 2…)"
          checked={adv.numberPerExtension}
          onChange={(v) => set('numberPerExtension', v)}
        />
      </Section>

      <Section title="Dates and file details">
        <Field
          label="Custom date format"
          hint="YYYY YY MMMM MMM MM M DD D dddd ddd HH mm ss. [text] is kept as is."
        >
          {(id) => (
            <input
              id={id}
              className={mono}
              placeholder="YYYY-MM-DD_HH-mm-ss"
              value={adv.customDateFormat}
              onChange={(e) => set('customDateFormat', e.target.value)}
              spellCheck={false}
            />
          )}
        </Field>
        <div className="sm:pt-6">
          <Check
            label="Use a photo's date taken (EXIF) for {date} and {time}, when it has one"
            checked={adv.useDateTaken}
            onChange={(v) => set('useDateTaken', v)}
          />
        </div>
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium">More pattern tokens</p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {TOKEN_HELP.filter((t) => t.advanced).map((t) => (
              <li key={t.token} className="flex items-start gap-2 text-xs">
                <button
                  type="button"
                  className="shrink-0 rounded border border-zinc-300 px-1.5 py-0.5 font-mono hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  onClick={() => addToken(t.token)}
                  title="Add to the end of the pattern"
                >
                  {t.token}
                </button>
                <span className="pt-0.5 text-zinc-600 dark:text-zinc-400">
                  {t.text}
                  {t.token === '{folder}' && !inFolder ? ' (empty now)' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <legend className="px-1 text-sm font-semibold">New names from a list</legend>
        <Field
          label="One name per line"
          hint="Line 1 goes to the first file in numbering order, and so on. It replaces {name}; the pattern and extension still apply. Blank lines keep the name."
        >
          {(id) => (
            <textarea
              id={id}
              rows={5}
              className={mono}
              value={adv.nameList}
              onChange={(e) => set('nameList', e.target.value)}
              spellCheck={false}
            />
          )}
        </Field>
      </fieldset>

      <Section title="Limits and clashes">
        <Field label="Longest name" hint="Characters, without the extension. 0 = no limit">
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              className={inputClass}
              value={adv.maxLength}
              onChange={(e) => set('maxLength', Math.max(0, num(e.target.value, 0)))}
            />
          )}
        </Field>
        <div className="flex flex-col gap-2 sm:pt-6">
          <Check
            label='Fix clashing names by adding " (2)", " (3)"…'
            checked={adv.autoFixDuplicates}
            onChange={(v) => set('autoFixDuplicates', v)}
          />
          <Check
            label="Normalize extensions (jpeg → jpg, tiff → tif, htm → html)"
            checked={adv.normalizeExtensions}
            onChange={(v) => set('normalizeExtensions', v)}
          />
        </div>
      </Section>

      <Presets options={options} onLoad={onChange} rows={rows} />
    </div>
  )
}

function Presets({
  options,
  onLoad,
  rows,
}: {
  options: RenameOptions
  onLoad: (o: RenameOptions) => void
  rows: RenameRow[]
}) {
  const [presets, setPresets] = useState<Preset[]>(loadPresets)
  const [name, setName] = useState('')
  const [note, setNote] = useState<string | null>(null)

  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <legend className="px-1 text-sm font-semibold">Presets and records</legend>
      <p className="-mt-1 mb-3 text-xs text-zinc-500">
        Presets save every rule, basic and advanced, in this browser.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          setPresets(savePreset(name.trim(), options))
          setNote(`Saved "${name.trim()}".`)
          setName('')
        }}
      >
        <input
          aria-label="Preset name"
          placeholder="Preset name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="submit"
          className={`${smallButton} shrink-0 whitespace-nowrap`}
          disabled={!name.trim()}
        >
          Save preset
        </button>
      </form>
      {presets.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {presets.map((p) => (
            <li key={p.name} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <button
                type="button"
                className={smallButton}
                onClick={() => {
                  onLoad(p.options)
                  setNote(`Loaded "${p.name}".`)
                }}
              >
                Load
              </button>
              <button
                type="button"
                className={smallButton}
                aria-label={`Delete preset ${p.name}`}
                onClick={() => {
                  setPresets(deletePreset(p.name))
                  setNote(`Deleted "${p.name}".`)
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p role="status" className="mt-2 text-xs text-zinc-500">
          {note}
        </p>
      )}
      <button
        type="button"
        className={`${smallButton} mt-3`}
        disabled={rows.length === 0}
        onClick={() =>
          downloadBlob(
            new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }),
            'rename-list.csv',
          )
        }
      >
        Download old and new names (CSV)
      </button>
    </fieldset>
  )
}
