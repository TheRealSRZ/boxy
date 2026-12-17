import { Download, RefreshCw, Scissors, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { Check, Field, Section, cardClass, SectionHeading } from '../../components/Form'
import { HelpTip } from '../../components/HelpTip'
import { NumberInput } from '../../components/NumberInput'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { downloadBlob } from '../../lib/download'
import { formatBytes } from '../../lib/format'
import { primaryButton, secondaryButton, smallButton } from '../../lib/formStyles'
import { Choices, PatternField, ProtectSection, RemoveButton } from '../../components/Controls'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { PageGrid } from './components/PageGrid'
import { PageListInput, PdfRowInfo } from './components/PdfRow'
import { usePdfFiles, type PdfItem } from './components/usePdfFiles'
import { formatPages, parsePages } from '../../lib/pages'
import { openDoc, readBookmarks } from '../../lib/pdfjs'
import {
  countSplitAdvanced,
  DEFAULT_SPLIT_OPTIONS,
  planSplit,
  splitPdf,
  type Bookmark,
  type SplitMode as Mode,
  type SplitOptions,
} from './lib/split'
import { keepPassword, splitPresets } from './presets'

interface Made {
  files: { name: string; blob: Blob; pages: number }[]
  options: SplitOptions
  item: PdfItem
}

const NAME_TOKENS = [
  { token: '{name}', label: 'the original name' },
  { token: '{part}', label: 'the bookmark or page numbers' },
  { token: '{pages}', label: 'the page numbers' },
  { token: '{n}', label: 'the file number' },
]

/** Show at most this many planned files; the rest are counted */
const LIST_LIMIT = 200

export function SplitMode() {
  const notify = useToast()
  const { items, add, unlock, clear } = usePdfFiles(notify, { single: true })
  const item = items[0] as PdfItem | undefined
  const [options, setOptions] = useState<SplitOptions>(DEFAULT_SPLIT_OPTIONS)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [marks, setMarks] = useState<{ file: File; list: Bookmark[] } | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const stopped = useRef(false)

  const set = <K extends keyof SplitOptions>(key: K, value: SplitOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))

  const ready = item?.state === 'ready' ? item : undefined
  const pageCount = ready?.pages ?? 0

  // Read the bookmarks once the PDF is open
  useEffect(() => {
    if (!ready) return
    let live = true
    openDoc(ready.file, ready.password)
      .then(readBookmarks)
      .then((list) => live && setMarks({ file: ready.file, list }))
      .catch(() => live && setMarks({ file: ready.file, list: [] }))
    return () => {
      live = false
    }
  }, [ready])
  const bookmarks = marks && marks.file === ready?.file ? marks.list : null

  const plan = useMemo(
    () =>
      ready
        ? planSplit(options, ready.file.name, pageCount, bookmarks ?? [])
        : ({ ok: false, error: '' } as const),
    [ready, options, pageCount, bookmarks],
  )

  // Which new file each page goes into, for the page grid
  const partOf = useMemo(() => {
    const out = new Array<number>(pageCount).fill(0)
    if (plan.ok) plan.parts.forEach((p, i) => p.pages.forEach((page) => (out[page] ||= i + 1)))
    return out
  }, [plan, pageCount])

  const picked = useMemo(() => {
    const parsed = parsePages(options.pick, pageCount)
    return new Set(parsed.ok ? parsed.groups.flatMap((g) => g.pages) : [])
  }, [options.pick, pageCount])

  function toggle(page: number) {
    setOptions((o) => {
      const parsed = parsePages(o.pick, pageCount)
      const now = new Set(parsed.ok ? parsed.groups.flatMap((g) => g.pages) : [])
      if (now.has(page)) now.delete(page)
      else now.add(page)
      return { ...o, pick: formatPages([...now].sort((a, b) => a - b)) }
    })
  }

  const upToDate = made && ready && made.item === ready && made.options === options
  const advancedCount = countSplitAdvanced(options)

  async function run() {
    if (!ready) return
    if (!plan.ok) {
      notify({ kind: 'error', id: 'split', title: "Can't split yet", detail: plan.error })
      return
    }
    stopped.current = false
    const used = options
    const parts = plan.parts
    setProgress({ done: 0, total: parts.length })
    try {
      const bytes = new Uint8Array(await ready.file.arrayBuffer())
      const files = await splitPdf(
        bytes,
        ready.password,
        parts,
        used,
        (done) => setProgress({ done, total: parts.length }),
        () => stopped.current,
      )
      setMade({
        files: files.map((f) => ({
          name: f.name,
          pages: f.pages,
          blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
        })),
        options: used,
        item: ready,
      })
      if (stopped.current)
        notify({
          kind: 'info',
          id: 'split',
          title: `Stopped after ${files.length} of ${parts.length} files`,
          detail: 'The finished files can be downloaded. Split again to make them all.',
        })
    } catch (e) {
      notify({
        kind: 'error',
        id: 'split',
        title: `Couldn't split ${ready.file.name}`,
        detail:
          e instanceof Error && e.message
            ? e.message
            : 'Your browser may be low on memory. Try making fewer files at once.',
      })
    } finally {
      setProgress(null)
    }
  }

  const picker = (
    <DropZone
      onFiles={(files) => {
        setMade(null)
        void add(files)
      }}
      accept="application/pdf,.pdf"
      multiple={false}
      hint="One PDF"
      compact={Boolean(item)}
    />
  )
  if (!item) return picker

  const modeChoices: { id: Mode; label: string; note: string; unavailable?: string }[] = [
    { id: 'each', label: 'Every page', note: 'One PDF per page' },
    { id: 'every', label: 'Every few pages', note: 'Same number of pages in each' },
    { id: 'ranges', label: 'Page ranges', note: 'One PDF per range you type' },
    { id: 'pick', label: 'Pick pages', note: 'Keep or remove some pages' },
    {
      id: 'bookmarks',
      label: 'At bookmarks',
      note: 'One PDF per chapter',
      unavailable: bookmarks && bookmarks.length === 0 ? 'This PDF has no bookmarks' : undefined,
    },
  ]

  const basic = (
    <>
      <Section title="How to split">
        <Choices
          label="How to split"
          name="split-mode"
          value={options.mode}
          onChange={(v) => set('mode', v)}
          choices={modeChoices}
        />
        {options.mode === 'every' && (
          <Field
            label="Pages in each PDF"
            hint={
              pageCount
                ? `Makes ${Math.ceil(pageCount / Math.max(1, options.every))} PDFs. The last one may be shorter.`
                : undefined
            }
          >
            {(id) => (
              <NumberInput
                id={id}
                name="Pages in each PDF"
                value={options.every}
                onChange={(v) => set('every', v)}
                fallback={DEFAULT_SPLIT_OPTIONS.every}
                min={1}
                max={Math.max(1, pageCount)}
              />
            )}
          </Field>
        )}
        {options.mode === 'ranges' && (
          <div className="sm:col-span-2">
            <Field
              label="Page ranges"
              hint="Each range becomes its own PDF. Separate them with commas, like 1-3, 4-10, 11-end."
              help="A range can be one page (5), a span (2-4), open-ended (8- or 8-end) or a word (odd, even). Writing 5-1 saves the pages backwards."
            >
              {(id) => (
                <PageListInput
                  id={id}
                  value={options.ranges}
                  onChange={(v) => set('ranges', v)}
                  pages={pageCount}
                  placeholder="1-3, 4-10, 11-end"
                />
              )}
            </Field>
          </div>
        )}
        {options.mode === 'pick' && (
          <>
            <Choices
              label="Picked pages"
              name="split-pick"
              value={options.pickAction}
              onChange={(v) => set('pickAction', v)}
              columns="grid-cols-2"
              choices={[
                { id: 'keep', label: 'Keep them', note: 'Save only the picked pages' },
                { id: 'remove', label: 'Remove them', note: 'Save every other page' },
              ]}
            />
            <div className="sm:col-span-2">
              <Field
                label="Pages"
                hint="Press pages below, or type them, like 1-3, 5."
                help="Typed pages are saved in the order you type them, so 3, 1, 2 puts page 3 first. Pressing pages keeps them in page order."
              >
                {(id) => (
                  <PageListInput
                    id={id}
                    value={options.pick}
                    onChange={(v) => set('pick', v)}
                    pages={pageCount}
                    placeholder="e.g. 1-3, 5"
                  />
                )}
              </Field>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Pick quickly">
                {(
                  [
                    ['all', 'Pick all'],
                    ['odd', 'Pick odd pages'],
                    ['even', 'Pick even pages'],
                    ['', 'Clear picks'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    className={smallButton}
                    disabled={value === 'even' && pageCount < 2}
                    onClick={() => set('pick', value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {options.mode === 'bookmarks' && bookmarks && bookmarks.length > 0 && (
          <p className="text-sm text-ink-2 sm:col-span-2">
            Splits at the {bookmarks.length} top-level{' '}
            {bookmarks.length === 1 ? 'bookmark' : 'bookmarks'}.
            {Math.min(...bookmarks.map((b) => b.page)) > 0 &&
              ' Pages before the first one are saved as their own file.'}
          </p>
        )}
      </Section>

      {ready && (
        <fieldset className={cardClass}>
          <SectionHeading
            title="Pages"
            description={
              options.mode === 'pick'
                ? `${picked.size} of ${pageCount} picked. Press a page to ${options.pickAction === 'keep' ? 'keep' : 'remove'} it.`
                : 'The badge shows which new PDF each page goes into.'
            }
          />
          <PageGrid
            file={ready.file}
            password={ready.password}
            count={pageCount}
            partOf={partOf}
            picked={options.mode === 'pick' ? picked : undefined}
            removing={options.pickAction === 'remove'}
            onToggle={options.mode === 'pick' ? toggle : undefined}
          />
        </fieldset>
      )}
    </>
  )

  const advanced = (
    <>
      <Section title="Names and details">
        <PatternField
          value={options.namePattern}
          onChange={(v) => set('namePattern', v)}
          tokens={NAME_TOKENS}
          help="{part} is the bookmark's title when splitting at bookmarks, and the page numbers otherwise. {n} numbers the files 1, 2, 3 (01, 02… when there are 10 or more)."
          hint="The .pdf is added for you. Names that clash get (2), (3)…"
        />
        <div className="space-y-2 sm:col-span-2">
          <Check
            label="Keep the title and author of the original"
            checked={options.keepInfo}
            onChange={(v) => set('keepInfo', v)}
            help="Copies the title, author, subject and keywords into every new PDF."
          />
          <div className={options.mode === 'ranges' ? '' : 'opacity-60'}>
            <Check
              label="With page ranges, also save the pages no range covers"
              checked={options.leftovers}
              onChange={(v) => set('leftovers', v)}
              help="They go into one extra PDF, named with {part} as rest. Only used when splitting by page ranges."
            />
          </div>
        </div>
      </Section>
      <ProtectSection
        password={options.info.password}
        onChange={(password) => set('info', { ...options.info, password })}
        what="each new PDF"
      />
      <PresetsPanel
        store={splitPresets}
        options={options}
        onLoad={(o) => setOptions(keepPassword(o, options))}
        description="Save how you split, to use again with other PDFs."
      />
    </>
  )

  const parts = plan.ok ? plan.parts : []
  const doneFiles = upToDate ? made.files : null

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix="split"
            tab={tab}
            onTab={setTab}
            advancedCount={advancedCount}
            help="Basic covers how to cut the PDF, with a picture of every page. Advanced sets the file names, keeps the original's details, and can add a password."
            onReset={() => {
              setOptions(DEFAULT_SPLIT_OPTIONS)
              notify({
                kind: 'info',
                id: 'split-reset',
                title: 'Settings are back to the defaults',
              })
            }}
          >
            {tab === 'basic' ? basic : advanced}
          </SettingsArea>
        </>
      }
      side={
        <SidePanel
          id="split-files"
          title={
            doneFiles
              ? `${doneFiles.length} new ${doneFiles.length === 1 ? 'PDF' : 'PDFs'}`
              : plan.ok
                ? `Makes ${parts.length} ${parts.length === 1 ? 'PDF' : 'PDFs'}`
                : 'New PDFs'
          }
          help="The list shows the files the split will make, updated as you change the settings. Nothing is saved until you press the button."
          busy={progress !== null}
          top={
            <div className="flex items-center gap-3">
              <PdfRowInfo item={item} onUnlock={(pw) => void unlock(item.id, pw)} />
              <RemoveButton
                name={item.file.name}
                onClick={() => {
                  clear()
                  setMade(null)
                }}
                disabled={progress !== null}
              />
            </div>
          }
          footer={
            progress ? (
              <>
                <ProgressBar
                  label={`Saving ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`}
                  value={(progress.done / progress.total) * 100}
                />
                <button
                  type="button"
                  className={`${secondaryButton} w-full`}
                  onClick={() => (stopped.current = true)}
                >
                  <Square aria-hidden="true" className="size-4" />
                  Stop
                </button>
              </>
            ) : doneFiles ? (
              <>
                <p className="text-sm text-ink-2" role="status">
                  {formatBytes(item.file.size)} →{' '}
                  {formatBytes(doneFiles.reduce((s, f) => s + f.blob.size, 0))} in{' '}
                  {doneFiles.length} {doneFiles.length === 1 ? 'file' : 'files'}
                </p>
                <DownloadButton
                  files={doneFiles}
                  zipName={`${item.file.name.replace(/\.pdf$/i, '')}-split.zip`}
                />
                <button type="button" className={`${secondaryButton} w-full`} onClick={run}>
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Split again
                </button>
              </>
            ) : (
              <>
                {made && (
                  <StaleNote>
                    Settings changed since the last split. Split again to update.
                  </StaleNote>
                )}
                {!plan.ok && plan.error && ready && (
                  <p className="text-sm font-medium text-danger" role="status">
                    {plan.error}
                  </p>
                )}
                <button
                  type="button"
                  className={`${primaryButton} w-full`}
                  onClick={run}
                  disabled={!ready || !plan.ok}
                >
                  <Scissors aria-hidden="true" className="size-4" />
                  {parts.length === 1
                    ? `Save ${parts[0].pages.length} ${parts[0].pages.length === 1 ? 'page' : 'pages'} as a PDF`
                    : `Split into ${parts.length} PDFs`}
                </button>
              </>
            )
          }
        >
          {ready && (
            <ol className="divide-y divide-line">
              {(doneFiles ?? parts).slice(0, LIST_LIMIT).map((p, i) => {
                const pages = 'blob' in p ? p.pages : p.pages.length
                return (
                  <li key={`${p.name}-${i}`} className="flex items-center gap-3 px-4 py-2">
                    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-text">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="truncate font-medium" title={p.name}>
                        {p.name}
                      </p>
                      <p className="text-xs text-ink-2">
                        {pages} {pages === 1 ? 'page' : 'pages'}
                        {'blob' in p && ` · ${formatBytes(p.blob.size)}`}
                      </p>
                    </div>
                    {'blob' in p && (
                      <button
                        type="button"
                        className="inline-flex size-9 items-center justify-center rounded-md text-accent-text hover:bg-accent-soft"
                        title="Download"
                        aria-label={`Download ${p.name}`}
                        onClick={() => downloadBlob(p.blob, p.name)}
                      >
                        <Download aria-hidden="true" className="size-4" />
                      </button>
                    )}
                  </li>
                )
              })}
              {(doneFiles ?? parts).length > LIST_LIMIT && (
                <li className="px-4 py-2 text-sm text-ink-3">
                  …and {(doneFiles ?? parts).length - LIST_LIMIT} more
                </li>
              )}
            </ol>
          )}
          {ready && !plan.ok && parts.length === 0 && (
            <div className="flex items-start gap-1 px-4 py-3 text-sm text-ink-3">
              <span>Choose how to split, and the new files show here.</span>
              <HelpTip label="Why is the list empty?">
                {plan.error || 'Pick a way to split.'}
              </HelpTip>
            </div>
          )}
        </SidePanel>
      }
    />
  )
}
