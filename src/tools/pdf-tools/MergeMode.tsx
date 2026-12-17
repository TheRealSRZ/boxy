import { ArrowDownAZ, ArrowUpZA, Combine, RefreshCw, RotateCw, ArrowDownUp } from 'lucide-react'
import { useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { Check, Field, Section } from '../../components/Form'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { formatBytes } from '../../lib/format'
import { inputClass, primaryButton, secondaryButton, smallButton } from '../../lib/formStyles'
import {
  Choices,
  DocDetailsSection,
  FileNameField,
  ProtectSection,
  RemoveButton,
} from '../../components/Controls'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { PageListInput, PdfRowInfo } from './components/PdfRow'
import { SortableList } from './components/SortableList'
import { moveItem } from './lib/list'
import { usePdfFiles, type PdfItem } from './components/usePdfFiles'
import {
  countMergeAdvanced,
  DEFAULT_MERGE_OPTIONS,
  mergePdfs,
  MergeError,
  type MergeOptions,
  type Rotation,
} from './lib/merge'
import { pagesOrAll, safeFileName } from '../../lib/pages'
import { PAPER } from '../../lib/pdfDoc'
import { keepPassword, mergePresets } from './presets'

const PDF_ACCEPT = 'application/pdf,.pdf'

const TURNS: { id: Rotation; label: string }[] = [
  { id: 0, label: "Don't turn" },
  { id: 90, label: 'Turn right (90°)' },
  { id: 180, label: 'Upside down (180°)' },
  { id: 270, label: 'Turn left (90°)' },
]

interface Result {
  blob: Blob
  name: string
  pages: number
  /** What it was made from, to tell when it's out of date */
  options: MergeOptions
  items: PdfItem[]
}

export function MergeMode() {
  const notify = useToast()
  const { items, setItems, add, unlock, remove, clear, patch } = usePdfFiles(notify)
  const [options, setOptions] = useState<MergeOptions>(DEFAULT_MERGE_OPTIONS)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  const set = <K extends keyof MergeOptions>(key: K, value: MergeOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))

  const ready = items.filter((i) => i.state === 'ready')
  const blocked = items.filter((i) => i.state !== 'ready')
  const totalPages = ready.reduce((sum, i) => {
    const picked = pagesOrAll(i.range, i.pages)
    return sum + (typeof picked === 'string' ? 0 : picked.length)
  }, 0)
  const upToDate = result && result.options === options && result.items === items
  const outName = `${safeFileName(options.fileName.trim() || 'merged', 'merged')}.pdf`
  const advancedCount = countMergeAdvanced(
    options,
    items.map((i) => ({ pages: i.range, rotate: i.rotate })),
  )

  function sortBy(kind: 'az' | 'za' | 'reverse') {
    setItems((prev) => {
      if (kind === 'reverse') return prev.slice().reverse()
      const sorted = prev
        .slice()
        .sort((a, b) =>
          a.file.name.localeCompare(b.file.name, undefined, { numeric: true, sensitivity: 'base' }),
        )
      return kind === 'az' ? sorted : sorted.reverse()
    })
  }

  async function run() {
    if (items.some((i) => i.state === 'reading')) {
      notify({
        kind: 'info',
        id: 'merge',
        title: 'Still opening some files',
        detail: 'Try again in a moment.',
      })
      return
    }
    if (blocked.length) {
      const locked = blocked.filter((i) => i.state === 'locked').length
      notify({
        kind: 'warning',
        id: 'merge',
        title: locked ? 'Some PDFs are still locked' : "Some files couldn't be opened",
        detail: locked
          ? 'Type their passwords in the list, or remove them, then merge again.'
          : 'Remove the files marked in the list, then merge again.',
      })
      return
    }
    const badRange = ready.find((i) => typeof pagesOrAll(i.range, i.pages) === 'string')
    if (badRange) {
      setTab('advanced')
      notify({
        kind: 'error',
        id: 'merge',
        title: `Check the pages for ${badRange.file.name}`,
        detail: String(pagesOrAll(badRange.range, badRange.pages)),
      })
      return
    }
    const list = items
    const used = options
    setProgress({ done: 0, total: list.length })
    try {
      const sources = await Promise.all(
        list.map(async (i) => ({
          name: i.file.name,
          bytes: new Uint8Array(await i.file.arrayBuffer()),
          password: i.password,
          pages: i.range,
          rotate: i.rotate,
        })),
      )
      const { bytes, pageCount } = await mergePdfs(sources, used, (done) =>
        setProgress({ done, total: list.length }),
      )
      setResult({
        blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
        name: outName,
        pages: pageCount,
        options: used,
        items: list,
      })
    } catch (e) {
      notify({
        kind: 'error',
        id: 'merge',
        title:
          e instanceof MergeError && e.file
            ? `Couldn't merge ${e.file}`
            : "Couldn't merge the PDFs",
        detail:
          e instanceof Error && e.message
            ? e.message
            : 'Your browser may be low on memory. Try fewer or smaller files.',
      })
    } finally {
      setProgress(null)
    }
  }

  const picker = (
    <DropZone
      onFiles={(files) => void add(files)}
      accept={PDF_ACCEPT}
      hint="PDF files, in the order you want them"
      compact={items.length > 0}
    />
  )
  if (items.length === 0) return picker

  const basic = (
    <>
      <Section
        title="Order"
        description="Files are joined top to bottom, as in the list. Drag them there, or sort them here."
      >
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="button" className={smallButton} onClick={() => sortBy('az')}>
            <ArrowDownAZ aria-hidden="true" className="size-4" />
            Sort A to Z
          </button>
          <button type="button" className={smallButton} onClick={() => sortBy('za')}>
            <ArrowUpZA aria-hidden="true" className="size-4" />
            Sort Z to A
          </button>
          <button type="button" className={smallButton} onClick={() => sortBy('reverse')}>
            <ArrowDownUp aria-hidden="true" className="size-4" />
            Reverse order
          </button>
        </div>
      </Section>
      <Section title="Save as">
        <FileNameField
          value={options.fileName}
          onChange={(v) => set('fileName', v)}
          hint={`Saves as ${outName}`}
        />
      </Section>
    </>
  )

  const advanced = (
    <>
      <fieldset className="rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5">
        <legend className="float-left mb-3 w-full">
          <span className="text-base font-semibold text-ink">Pages from each file</span>
          <span className="mt-0.5 block text-sm font-normal text-ink-3">
            Take only some pages, or turn a file that's on its side.
          </span>
        </legend>
        <div className="clear-both" />
        <ul className="divide-y divide-line">
          {items.map((item) => (
            <li key={item.id} className="grid gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-2">
              <p className="truncate text-sm font-semibold sm:col-span-2" title={item.file.name}>
                {item.file.name}
              </p>
              {item.state === 'ready' ? (
                <>
                  <Field
                    label="Pages"
                    help="Like 1-3, 5, 8-end. Pages go in the order you type them, so 3, 1, 2 puts page 3 first. Also: odd, even."
                  >
                    {(id) => (
                      <PageListInput
                        id={id}
                        value={item.range}
                        onChange={(v) => patch(item.id, { range: v })}
                        pages={item.pages}
                        placeholder={item.pages === 1 ? 'The 1 page' : `All ${item.pages} pages`}
                      />
                    )}
                  </Field>
                  <Field label="Turn pages">
                    {(id) => (
                      <select
                        id={id}
                        className={inputClass}
                        value={item.rotate}
                        onChange={(e) =>
                          patch(item.id, { rotate: Number(e.target.value) as Rotation })
                        }
                      >
                        {TURNS.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                </>
              ) : (
                <p className="text-sm text-ink-3 sm:col-span-2">
                  {item.state === 'locked'
                    ? 'Unlock it in the list first.'
                    : 'Not available for this file.'}
                </p>
              )}
            </li>
          ))}
        </ul>
      </fieldset>

      <Section
        title="Page size"
        help="Fitting scales each page to the sheet and centres it, so nothing is cut off. Links and form fields move with the page. Landscape pages go on landscape sheets."
      >
        <Choices
          label="Page size"
          name="merge-size"
          value={options.pageSize}
          onChange={(v) => set('pageSize', v)}
          choices={[
            { id: 'keep', label: 'Keep as they are', note: 'Each page keeps its size' },
            { id: 'first', label: 'Match the first page', note: 'Same size as page 1' },
            ...(['a4', 'letter', 'legal', 'a3', 'a5'] as const).map((id) => ({
              id,
              label: PAPER[id].label,
              note: `Fit every page to ${PAPER[id].label}`,
            })),
          ]}
        />
      </Section>

      <Section title="Printing and bookmarks">
        <Choices
          label="Blank pages"
          name="merge-blank"
          value={options.blankPages}
          onChange={(v) => set('blankPages', v)}
          help="For printing on both sides: a blank page after a file with an odd number of pages means the next file starts on a new sheet."
          choices={[
            { id: 'none', label: 'No blank pages' },
            {
              id: 'odd',
              label: 'Start each file on a new sheet',
              note: 'For double-sided printing',
            },
            { id: 'between', label: 'One blank page between files' },
          ]}
        />
        <div className="sm:col-span-2">
          <Check
            label="Add a bookmark for each file"
            checked={options.bookmarks}
            onChange={(v) => set('bookmarks', v)}
            help="Bookmarks show in the side panel of PDF readers, named after each file, so readers can jump straight to it."
          />
        </div>
      </Section>

      <DocDetailsSection info={options.info} onChange={(info) => set('info', info)} />
      <ProtectSection
        password={options.info.password}
        onChange={(password) => set('info', { ...options.info, password })}
      />

      <PresetsPanel
        store={mergePresets}
        options={options}
        onLoad={(o) => setOptions(keepPassword(o, options))}
        description="Save these settings to use again. Pages and turns for each file aren't included."
      />
    </>
  )

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix="merge"
            tab={tab}
            onTab={setTab}
            advancedCount={advancedCount}
            help="Basic covers the order and the file name. Advanced lets you take some pages from each file, fit pages to one paper size, add bookmarks and blank pages for printing, and set a password."
            onReset={() => {
              setOptions(DEFAULT_MERGE_OPTIONS)
              setItems((prev) => prev.map((i) => ({ ...i, range: '', rotate: 0 })))
              notify({
                kind: 'info',
                id: 'merge-reset',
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
          id="merge-files"
          title={`${items.length} ${items.length === 1 ? 'PDF' : 'PDFs'}${totalPages ? ` · ${totalPages} pages` : ''}`}
          help="The files are joined in this order. Drag a file by its handle, or use the arrows, to move it."
          onClear={() => {
            clear()
            setResult(null)
          }}
          busy={progress !== null}
          footer={
            progress ? (
              <ProgressBar
                label={`Merging file ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`}
                value={(progress.done / progress.total) * 100}
              />
            ) : upToDate ? (
              <>
                <p className="text-sm text-ink-2" role="status">
                  {result.name} · {result.pages} pages · {formatBytes(result.blob.size)}
                </p>
                <DownloadButton files={[{ name: result.name, blob: result.blob }]} />
                <button type="button" className={`${secondaryButton} w-full`} onClick={run}>
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Merge again
                </button>
              </>
            ) : (
              <>
                {result && (
                  <StaleNote>
                    Files or settings changed since the last merge. Merge again to update.
                  </StaleNote>
                )}
                <button
                  type="button"
                  className={`${primaryButton} w-full`}
                  onClick={run}
                  disabled={items.length === 0}
                >
                  <Combine aria-hidden="true" className="size-4" />
                  {items.length === 1 ? 'Save as one PDF' : `Merge ${items.length} PDFs`}
                </button>
                {items.length === 1 && (
                  <p className="text-xs text-ink-3">Add another PDF to join them together.</p>
                )}
              </>
            )
          }
        >
          <SortableList
            items={items}
            keyOf={(i) => i.id}
            nameOf={(i) => i.file.name}
            disabled={progress !== null}
            onMove={(from, to) => setItems((prev) => moveItem(prev, from, to))}
            actions={(item) => (
              <RemoveButton
                name={item.file.name}
                onClick={() => remove(item.id)}
                disabled={progress !== null}
              />
            )}
          >
            {(item) => (
              <PdfRowInfo
                item={item}
                rotate={item.rotate}
                onUnlock={(pw) => void unlock(item.id, pw)}
                meta={
                  item.range.trim() || item.rotate ? (
                    <p className="text-xs text-ink-2">
                      {item.range.trim()
                        ? `Pages ${item.range.trim()} of ${item.pages}`
                        : `${item.pages} pages`}
                      {item.rotate ? (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-accent-text">
                          · <RotateCw aria-hidden="true" className="size-3" /> {item.rotate}°
                        </span>
                      ) : null}
                    </p>
                  ) : undefined
                }
              />
            )}
          </SortableList>
        </SidePanel>
      }
    />
  )
}
