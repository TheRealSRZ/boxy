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
import { renamerPresets } from './presets'
import { PresetsPanel } from '../../components/PresetsPanel'
import { Download, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { chipButton, inputClass, smallButton, textButton } from '../../lib/formStyles'
import { cardClass, Check, Field, Section, SectionHeading } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'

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
          className={textButton}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          Reset advanced
        </button>
      </div>

      <Section
        title="Which files"
        description="Rename only some of the files. The rest keep their names."
        help="Files left out still count for clashes, so two files can't end up with the same name. They don't get a number from {n}."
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

      <fieldset className={cardClass}>
        <SectionHeading
          title="More find and replace rules"
          description="Run in order after the basic find and replace."
          help="Each rule works on the result of the one before. Use several simple rules instead of one long regular expression: they're easier to check in the preview."
        />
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
                className="rounded-lg border border-line bg-sunken/60 p-3"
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
                    <Trash2 aria-hidden="true" className="size-4" />
                    Remove
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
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
          <Plus aria-hidden="true" className="size-4" />
          Add rule
        </button>
      </fieldset>

      <Section
        title="Remove and insert"
        description="Counted in characters of the name, without the extension."
        help='For "IMG_0042", removing 4 from the start gives "0042". Insert "x" after 3 characters from the start of "abcdef" gives "abcxdef".'
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Remove from start">
            {(id) => (
              <NumberInput
                id={id}
                name="Remove from start"
                fallback={0}
                min={0}
                value={adv.removeFirst}
                onChange={(v) => set('removeFirst', v)}
              />
            )}
          </Field>
          <Field label="Remove from end">
            {(id) => (
              <NumberInput
                id={id}
                name="Remove from end"
                fallback={0}
                min={0}
                value={adv.removeLast}
                onChange={(v) => set('removeLast', v)}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Remove starting at" hint="0 = off">
            {(id) => (
              <NumberInput
                id={id}
                name="Remove starting at"
                fallback={0}
                min={0}
                value={adv.removeFrom}
                onChange={(v) => set('removeFrom', v)}
              />
            )}
          </Field>
          <Field label="How many">
            {(id) => (
              <NumberInput
                id={id}
                name="How many"
                fallback={0}
                min={0}
                value={adv.removeCount}
                onChange={(v) => set('removeCount', v)}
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
              <NumberInput
                id={id}
                name="After characters"
                fallback={0}
                min={0}
                value={adv.insertOffset}
                onChange={(v) => set('insertOffset', v)}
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
        <Field
          label="Word separators"
          hint="Spaces, _ - and . between words"
          help="Underscores or hyphens are safest for websites and command lines, where spaces can cause trouble."
        >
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
            <NumberInput
              id={id}
              name="Pad numbers"
              fallback={0}
              min={0}
              max={10}
              value={adv.padNumbersTo}
              onChange={(v) => set('padNumbersTo', v)}
            />
          )}
        </Field>
        <Field
          label="Naming style"
          hint="Applied to the whole new name, after the pattern"
          help="snake_case and kebab-case are common for code and web files. camelCase and PascalCase join words with capitals and no separators."
        >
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
        <Field
          label="Number style for {n}"
          help="Letters go a … z, then aa, ab. Roman numerals suit chapters or volumes."
        >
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
        <Field
          label="Sort by"
          help="Overrides the order chosen under Basic. Sorting only changes the numbering; files keep their place in the list."
        >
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
          help="Replaces the Basic date format when filled in. MMMM is the month name (December), dddd the weekday (Wednesday), HH the hour from 00 to 23. Write YYYY-MM-DD [at] HH.mm for 2026-12-16 at 14.30."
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
            help="Cameras and phones store when a photo was taken inside the file. Copying a photo changes its modified date but not this one. Files without it use the date modified."
          />
        </div>
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium">More pattern tokens</p>
          <p className="mb-3 text-xs text-ink-3">
            Press a token to add it to the end of the pattern.
          </p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {TOKEN_HELP.filter((t) => t.advanced).map((t) => (
              <li key={t.token} className="flex items-start gap-2 text-sm">
                <button
                  type="button"
                  className={`${chipButton} shrink-0`}
                  onClick={() => addToken(t.token)}
                  aria-label={`Add ${t.token} to the pattern`}
                  title="Add to the end of the pattern"
                >
                  {t.token}
                </button>
                <span className="pt-1 text-ink-2">
                  {t.text}
                  {t.token === '{folder}' && !inFolder ? ' (empty now)' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <fieldset className={cardClass}>
        <SectionHeading
          title="New names from a list"
          help="Paste a column from a spreadsheet to give every file a name of your own. Extra lines are ignored; files past the end of the list keep their name."
        />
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
        <Field
          label="Longest name"
          hint="Characters, without the extension. 0 = no limit"
          help="Long names get cut at the end. Useful for old systems, USB sticks or music players that can't show long names."
        >
          {(id) => (
            <NumberInput
              id={id}
              name="Longest name"
              fallback={0}
              min={0}
              value={adv.maxLength}
              onChange={(v) => set('maxLength', v)}
            />
          )}
        </Field>
        <div className="flex flex-col gap-2 sm:pt-6">
          <Check
            label='Fix clashing names by adding " (2)", " (3)"…'
            checked={adv.autoFixDuplicates}
            onChange={(v) => set('autoFixDuplicates', v)}
            help="Two files can't share a name in one folder. With this on, the second one gets (2) instead of blocking the save. The preview marks every name that was changed this way."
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
  return (
    <PresetsPanel
      store={renamerPresets}
      options={options}
      onLoad={onLoad}
      title="Presets and records"
      description="Presets save every rule, basic and advanced, in this browser."
    >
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
        <Download aria-hidden="true" className="size-4" />
        Download old and new names (CSV)
      </button>
    </PresetsPanel>
  )
}
