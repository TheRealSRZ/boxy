import {
  ExternalLink,
  FileCheck2,
  FileOutput,
  FilePlus2,
  Monitor,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Choices, PasswordInput, RemoveButton, UnlockForm } from '../../components/Controls'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { Check, Field, Section } from '../../components/Form'
import { PdfThumb } from '../../components/PdfThumb'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { formatBytes } from '../../lib/format'
import { inputClass, primaryButton, secondaryButton, smallButton } from '../../lib/formStyles'
import { ensureIsolated, type Isolation } from '../../lib/isolation'
import {
  canUseComputerFonts,
  computerFonts,
  computerFontsAllowed,
  fetchFreeFont,
  fontFamilies,
  freeCandidates,
  planFont,
  readDocumentFonts,
  toSfnt,
  type DocFont,
  type FontFile,
  type FontSource,
} from './lib/fonts'
import {
  bytesToDownload,
  ConverterStuckError,
  convertToPdf,
  downloadOffice,
  downloadSize,
  PasswordNeededError,
  startOffice,
} from './lib/office'
import { finishPdf } from './lib/protect'
import {
  countToPdfAdvanced,
  DEFAULT_TO_PDF,
  filterData,
  pageRange,
  pdfName,
  type ToPdfOptions,
} from './lib/toPdf'
import { toPdfPresets } from './presets'

const ACCEPT = '.docx,.docm,.dotx,.doc,.odt,.ott,.rtf'

interface Item {
  id: number
  file: File
  /** null = can't list (e.g. .doc); undefined = still reading */
  fonts?: DocFont[] | null
  state: 'waiting' | 'converting' | 'done' | 'error' | 'locked'
  password?: string
  wrong?: boolean
  error?: string
  result?: { blob: Blob; name: string; pages: number; file: File; url: string }
}

interface Added {
  families: string[]
  file: FontFile
}

type Engine =
  | { step: 'idle' }
  | { step: 'download'; loaded: number; total: number }
  | { step: 'start' }
  | { step: 'convert'; done: number; total: number }

let nextId = 1

const SOURCE_LABEL: Record<FontSource['kind'], string> = {
  embedded: 'In the file',
  builtin: 'Included',
  symbols: 'Symbols, built in',
  'same-size': 'Same-size stand-in',
  computer: 'From this computer',
  added: 'Added by you',
  free: 'Free download',
  missing: 'Missing',
}

/** The most free-font lookups in one visit */
const MAX_FONT_LOOKUPS = 40

export function ToPdfMode() {
  const notify = useToast()
  const [isolation, setIsolation] = useState<Isolation | 'checking'>('checking')
  const [items, setItems] = useState<Item[]>([])
  const [options, setOptions] = useState<ToPdfOptions>(DEFAULT_TO_PDF)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [engine, setEngine] = useState<Engine>({ step: 'idle' })
  const [made, setMade] = useState<{ options: ToPdfOptions; items: Item[]; fonts: number } | null>(
    null,
  )
  const [needDownload, setNeedDownload] = useState<number | null>(null)
  const [added, setAdded] = useState<Added[]>([])
  const [computer, setComputer] = useState<{ files: FontFile[]; found: Set<string> } | null>(null)
  const [free, setFree] = useState<Map<string, FontFile[]>>(new Map())
  const fontInput = useRef<HTMLInputElement>(null)
  const fontInputId = useId()

  const set = <K extends keyof ToPdfOptions>(key: K, value: ToPdfOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))

  // The converter needs a cross-origin isolated page; the first visit reloads once to get one
  useEffect(() => {
    let live = true
    void ensureIsolated().then((s) => live && setIsolation(s))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (isolation !== 'ready') return
    void bytesToDownload()
      .then(setNeedDownload)
      .catch(() => setNeedDownload(null))
  }, [isolation])

  const patch = useCallback((id: number, change: Partial<Item>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)))
  }, [])

  // ---- Fonts ----
  const docFonts = useMemo(() => {
    const map = new Map<string, DocFont>()
    for (const i of items)
      for (const f of i.fonts ?? []) {
        const k = f.name.toLowerCase()
        const prev = map.get(k)
        map.set(k, { name: f.name, embedded: f.embedded || Boolean(prev?.embedded) })
      }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [items])

  const have = useMemo(
    () => ({
      computer: computer?.found ?? new Set<string>(),
      added: new Set(added.flatMap((a) => a.families.map((f) => f.toLowerCase()))),
      free: new Set([...free].filter(([, files]) => files.length > 0).map(([id]) => id)),
    }),
    [computer, added, free],
  )
  const plans = docFonts.map((f) => ({ font: f, source: planFont(f, have) }))
  const missing = plans.filter((p) => p.source.kind === 'missing')

  // Look up free fonts as soon as a document needs them, so the list is right before converting
  const tried = useRef(new Set<string>())
  useEffect(() => {
    if (!options.freeFonts) return
    const ids = docFonts
      .filter(
        (f) =>
          !f.embedded &&
          !have.computer.has(f.name.toLowerCase()) &&
          !have.added.has(f.name.toLowerCase()),
      )
      .flatMap((f) => freeCandidates(f.name))
      .filter((id) => !tried.current.has(id))
      // A document can list thousands of font names: look up a sensible number
      .slice(0, Math.max(0, MAX_FONT_LOOKUPS - tried.current.size))
    for (const id of ids) {
      tried.current.add(id)
      void fetchFreeFont(id).then((files) => setFree((m) => new Map(m).set(id, files)))
    }
  }, [docFonts, options.freeFonts, have])

  // Fonts from this computer, if allowed before
  useEffect(() => {
    if (!options.computerFonts || !canUseComputerFonts() || !docFonts.length) return
    let live = true
    void computerFontsAllowed().then(async (ok) => {
      if (!ok || !live) return
      const got = await computerFonts(docFonts.map((f) => f.name)).catch(() => null)
      if (got && live) setComputer(got)
    })
    return () => {
      live = false
    }
  }, [options.computerFonts, docFonts])

  async function allowComputerFonts() {
    try {
      const got = await computerFonts(docFonts.map((f) => f.name))
      setComputer(got)
      set('computerFonts', true)
      notify({
        kind: got.found.size ? 'success' : 'info',
        id: 'fonts',
        title: got.found.size
          ? `Found ${got.found.size} of the document's fonts on this computer`
          : 'None of the missing fonts are installed on this computer',
        detail: got.found.size ? undefined : 'Add the font files instead, if you have them.',
      })
    } catch {
      notify({
        kind: 'warning',
        id: 'fonts',
        title: "Couldn't read this computer's fonts",
        detail:
          'The browser blocked it. Allow "Fonts" for this site in the address bar, or add the font files instead.',
      })
    }
  }

  async function addFontFiles(list: FileList | null) {
    if (!list?.length) return
    const ok: Added[] = []
    const bad: string[] = []
    for (const f of Array.from(list)) {
      const data = await toSfnt(new Uint8Array(await f.arrayBuffer())).catch(() => null)
      const families = data ? fontFamilies(data) : []
      if (!data || !families.length) bad.push(f.name)
      else
        ok.push({
          families,
          file: { filename: `added-${nextId++}-${f.name.replace(/[^\w.-]/g, '_')}`, data },
        })
    }
    setAdded((a) => [...a, ...ok])
    if (ok.length)
      notify({
        kind: 'success',
        id: 'fonts',
        title: `Added ${[...new Set(ok.flatMap((a) => a.families))].join(', ')}`,
      })
    if (bad.length)
      notify({
        kind: 'error',
        id: 'fonts-bad',
        title: `Couldn't read ${bad.join(', ')}`,
        detail: 'Use .ttf, .otf, .ttc or .woff font files. WOFF2 files need converting first.',
      })
  }

  // ---- Files ----
  function addFiles(files: File[]) {
    const fresh: Item[] = files.map((file) => ({ id: nextId++, file, state: 'waiting' }))
    setItems((prev) => [...prev, ...fresh])
    for (const it of fresh)
      void it.file
        .arrayBuffer()
        .then((b) => readDocumentFonts(new Uint8Array(b)))
        .then((fonts) => patch(it.id, { fonts }))
        .catch(() => patch(it.id, { fonts: null }))
  }

  const busy = engine.step !== 'idle'
  const done = items.filter((i) => i.state === 'done' && i.result)
  const upToDate =
    made &&
    made.options === options &&
    made.items.length === items.length &&
    done.length === items.length &&
    made.fonts === fontSetSize()

  function fontSetSize() {
    return (
      added.length +
      (computer?.files.length ?? 0) +
      [...free.values()].reduce((s, f) => s + f.length, 0)
    )
  }

  async function run(only?: number[]) {
    if (isolation !== 'ready') return
    const filter = filterData(options)
    if (typeof filter !== 'string') {
      setTab('advanced')
      notify({
        kind: 'error',
        id: 'to-pdf',
        title: 'Check the pages to convert',
        detail: filter.error,
      })
      return
    }
    if (options.password && options.archive !== 'none') {
      setTab('advanced')
      notify({
        kind: 'error',
        id: 'to-pdf',
        title: "An archive PDF can't have a password",
        detail: 'PDF/A files must open for anyone. Turn off one of the two.',
      })
      return
    }
    const list = items.filter((i) =>
      only ? only.includes(i.id) : i.state !== 'locked' || i.password,
    )
    if (!list.length) return
    const used = options
    let stage: Engine['step'] = 'idle'
    try {
      // 1. Download LibreOffice once
      const left = await bytesToDownload().catch(() => 1)
      if (left > 0) {
        const total = await downloadSize()
        stage = 'download'
        setEngine({ step: 'download', loaded: total - left, total })
        await downloadOffice((loaded, t) => setEngine({ step: 'download', loaded, total: t }))
        setNeedDownload(0)
      }
      // 2. Start it with the fonts it needs
      stage = 'start'
      setEngine({ step: 'start' })
      const fonts: FontFile[] = [...added.map((a) => a.file), ...(computer?.files ?? [])]
      if (used.freeFonts) for (const files of free.values()) fonts.push(...files)
      let converter = await startOffice(fonts)
      // 3. Convert each file
      let n = 0
      for (const it of list) {
        setEngine({ step: 'convert', done: n, total: list.length })
        patch(it.id, { state: 'converting', error: undefined })
        try {
          const input = new Uint8Array(await it.file.arrayBuffer())
          let made: Uint8Array
          try {
            made = await convertToPdf(converter, input, it.file.name, filter, it.password)
          } catch (e) {
            if (!(e instanceof ConverterStuckError)) throw e
            // Start LibreOffice again and give the file one more go
            converter = await startOffice(fonts)
            made = await convertToPdf(converter, input, it.file.name, filter, it.password)
          }
          const { bytes, pages } = await finishPdf(made, used.password)
          const name = pdfName(it.file.name)
          const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
          if (it.result) URL.revokeObjectURL(it.result.url)
          patch(it.id, {
            state: 'done',
            wrong: false,
            result: {
              blob,
              name,
              pages,
              file: new File([blob], name, { type: 'application/pdf' }),
              url: URL.createObjectURL(blob),
            },
          })
        } catch (e) {
          if (e instanceof PasswordNeededError)
            patch(it.id, { state: 'locked', wrong: Boolean(it.password) })
          else if (e instanceof ConverterStuckError) {
            patch(it.id, {
              state: 'error',
              error:
                'This file took too long to convert. Try it on its own, or close other tabs to free memory.',
            })
            // The converter was shut down; start it again for the next file
            if (list.indexOf(it) < list.length - 1) converter = await startOffice(fonts)
          } else
            patch(it.id, {
              state: 'error',
              error:
                "This file couldn't be converted. It may be damaged, or not a document LibreOffice can open.",
            })
        }
        n++
      }
      setMade({ options: used, items, fonts: fontSetSize() })
    } catch (e) {
      console.error(e)
      const offline = !navigator.onLine
      notify({
        kind: 'error',
        id: 'to-pdf',
        title:
          stage === 'download' || offline
            ? "Couldn't download the converter"
            : "Couldn't start the converter",
        detail: offline
          ? "You're offline. Connect once to download it; after that it works offline."
          : 'Your browser may be low on memory. Close other tabs and try again.',
      })
      setItems((prev) =>
        prev.map((i) => (i.state === 'converting' ? { ...i, state: 'waiting' } : i)),
      )
    } finally {
      setEngine({ step: 'idle' })
    }
  }

  // Locked files are retried once their password is typed
  const retry = useRef<number[] | null>(null)
  useEffect(() => {
    if (retry.current && !busy) {
      const ids = retry.current
      retry.current = null
      void run(ids)
    }
  })

  // ---- Rendering ----
  if (isolation === 'checking' || isolation === 'reloading')
    return (
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card">
        <ProgressBar label="Getting the converter ready…" />
      </div>
    )

  if (isolation === 'unsupported')
    return (
      <div
        role="alert"
        className="flex gap-3 rounded-xl border border-warn-line bg-warn-soft p-4 text-sm sm:p-5"
      >
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warn" />
        <div className="space-y-1">
          <p className="font-semibold text-ink">This browser can't run the Word to PDF converter</p>
          <p className="text-ink-2">
            It needs a feature that private windows and some older browsers turn off. Open Boxy in a
            normal window of an up-to-date Chrome, Edge, Firefox or Safari, then come back to this
            page. PDF to DOCX works here.
          </p>
        </div>
      </div>
    )

  const picker = (
    <DropZone
      onFiles={addFiles}
      accept={ACCEPT}
      hint="Word (.docx, .doc), Google Docs downloaded as .docx, OpenDocument (.odt) or .rtf"
      compact={items.length > 0}
    />
  )

  const downloadNote =
    needDownload && needDownload > 0
      ? `The first conversion downloads the converter (${formatBytes(needDownload)}) once. After that it starts in seconds, even offline.`
      : null

  if (items.length === 0)
    return (
      <div className="space-y-3">
        {picker}
        {downloadNote && <p className="text-sm text-ink-3">{downloadNote}</p>}
      </div>
    )

  const fontsSection = (
    <Section
      title="Fonts"
      description="A PDF looks like the original only with the same fonts. Here's where each one comes from."
      help={
        <>
          <p>
            <b>Same-size stand-in</b>: a free font with exactly the same letter widths (Carlito for
            Calibri, Liberation Sans for Arial…), so lines and pages break in the same places.
          </p>
          <p className="mt-2">
            <b>Missing</b>: a similar-looking font is used, so lines may break differently. Add the
            font file, or let Boxy use the fonts installed on this computer.
          </p>
        </>
      }
    >
      <div className="sm:col-span-2">
        {docFonts.length === 0 ? (
          <p className="text-sm text-ink-3">
            {items.some((i) => i.fonts === undefined)
              ? 'Reading fonts…'
              : 'Fonts are listed for .docx and .odt files.'}
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {plans.map(({ font, source }) => (
              <li
                key={font.name}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm"
              >
                <span className="font-medium text-ink">{font.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    source.kind === 'missing'
                      ? 'bg-warn-soft text-ink ring-1 ring-warn-line'
                      : 'bg-ok-soft text-ink ring-1 ring-ok-line'
                  }`}
                >
                  {SOURCE_LABEL[source.kind]}
                  {source.kind === 'same-size' ? `: ${source.family}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        {canUseComputerFonts() && (
          <button type="button" className={smallButton} onClick={() => void allowComputerFonts()}>
            <Monitor aria-hidden="true" className="size-4" />
            {computer ? 'Check this computer again' : 'Use fonts on this computer'}
          </button>
        )}
        <button type="button" className={smallButton} onClick={() => fontInput.current?.click()}>
          <FilePlus2 aria-hidden="true" className="size-4" />
          Add font files
        </button>
        <input
          ref={fontInput}
          id={fontInputId}
          type="file"
          accept=".ttf,.otf,.ttc,.woff"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            void addFontFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {missing.length > 0 && (
        <p className="text-sm text-ink-2 sm:col-span-2">
          {missing.length === 1
            ? `${missing[0].font.name} isn't`
            : `${missing.length} fonts aren't`}{' '}
          available, so a similar font will stand in.{' '}
          {canUseComputerFonts()
            ? 'If they are installed here, use the fonts on this computer.'
            : 'Add the font files to use the real ones.'}
        </p>
      )}
      <div className="sm:col-span-2">
        <Check
          label="Download free fonts the document uses"
          checked={options.freeFonts}
          onChange={(v) => set('freeFonts', v)}
          help="Fetches fonts from the free Google Fonts collection (through Fontsource and jsDelivr), like Roboto, Lato or Open Sans, which Google Docs uses a lot. Only the font's name is requested. Your document never leaves this device. Fonts are kept for next time."
        />
      </div>
    </Section>
  )

  const basic = (
    <>
      {fontsSection}
      <Section title="Pictures">
        <Choices
          label="Picture quality"
          name="to-pdf-quality"
          value={options.imageQuality}
          onChange={(v) => set('imageQuality', v)}
          columns="grid-cols-2 sm:grid-cols-4"
          help="Photos are saved as JPEG at this quality. Smaller files also lower very sharp pictures to 300 or 150 DPI, which still prints well. Text and drawings always stay sharp."
          choices={[
            { id: 'lossless', label: 'Exact', note: 'No quality lost' },
            { id: 'high', label: 'High', note: 'Best for most' },
            { id: 'balanced', label: 'Balanced', note: 'Smaller file' },
            { id: 'small', label: 'Smallest', note: 'For email' },
          ]}
        />
      </Section>
    </>
  )

  const range = pageRange(options.pages)
  const advanced = (
    <>
      <Section title="Pages and contents">
        <Field
          label="Pages"
          help="Like 1-3, 5, 8-. Leave empty for the whole document."
          hint={typeof range === 'string' ? 'Leave empty for all pages.' : range.error}
        >
          {(id) => (
            <input
              id={id}
              className={inputClass}
              value={options.pages}
              placeholder="All pages"
              aria-invalid={typeof range !== 'string' || undefined}
              onChange={(e) => set('pages', e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Check
            label="Include comments as PDF notes"
            checked={options.comments === 'notes'}
            onChange={(v) => set('comments', v ? 'notes' : 'none')}
            help="Comments added in Word or Google Docs show as small speech bubbles that open on click. Off: comments are left out, like when printing."
          />
          <Check
            label="Bookmarks from headings"
            checked={options.bookmarks}
            onChange={(v) => set('bookmarks', v)}
            help="PDF readers show the document's headings in a side panel, to jump between sections."
          />
          <Check
            label="Accessible PDF (tagged)"
            checked={options.accessible}
            onChange={(v) => set('accessible', v)}
            help="Adds the document's structure (headings, lists, tables, picture descriptions) so screen readers can read it in order. The file gets a little bigger."
          />
          <Check
            label="Keep form fields fillable"
            checked={options.formFields}
            onChange={(v) => set('formFields', v)}
            help="Text boxes, check boxes and drop-down lists from the document stay fillable in the PDF."
          />
        </div>
      </Section>
      <Section title="Archive and watermark">
        <Choices
          label="Archive format"
          name="to-pdf-archive"
          value={options.archive}
          onChange={(v) => set('archive', v)}
          columns="grid-cols-2 sm:grid-cols-4"
          help="PDF/A is for long-term storage, and some courts and governments ask for it. It embeds every font and turns off form fields and passwords. Pick PDF/A-2b unless you've been told otherwise."
          choices={[
            { id: 'none', label: 'Normal PDF' },
            { id: 'pdfa1', label: 'PDF/A-1b', note: 'Oldest, strictest' },
            { id: 'pdfa2', label: 'PDF/A-2b', note: 'Most asked for' },
            { id: 'pdfa3', label: 'PDF/A-3b', note: 'Allows attachments' },
          ]}
        />
        <Field
          label="Watermark"
          help="Large light text across every page, like DRAFT or CONFIDENTIAL."
        >
          {(id) => (
            <input
              id={id}
              className={inputClass}
              value={options.watermark}
              placeholder="e.g. DRAFT"
              onChange={(e) => set('watermark', e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Password to open"
          help="Uses AES-256, which every modern PDF reader opens. The password isn't saved in presets."
          hint={
            options.password
              ? 'Anyone opening the PDF will need it.'
              : 'Leave empty for no password.'
          }
        >
          {(id) => (
            <PasswordInput id={id} value={options.password} onChange={(v) => set('password', v)} />
          )}
        </Field>
      </Section>
      <PresetsPanel
        store={toPdfPresets}
        options={options}
        onLoad={(o) => setOptions({ ...o, password: options.password })}
        description="Save these settings to use again. Passwords and added fonts aren't saved."
      />
    </>
  )

  const progress =
    engine.step === 'download' ? (
      <ProgressBar
        label={`Downloading the converter… ${formatBytes(engine.loaded)} of ${formatBytes(engine.total)}`}
        value={(engine.loaded / Math.max(1, engine.total)) * 100}
      />
    ) : engine.step === 'start' ? (
      <ProgressBar label="Starting the converter…" />
    ) : engine.step === 'convert' ? (
      <ProgressBar
        label={`Converting file ${Math.min(engine.done + 1, engine.total)} of ${engine.total}`}
        value={(engine.done / engine.total) * 100}
      />
    ) : null

  const waiting = items.filter((i) => i.state !== 'done' || !upToDate)

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix="to-pdf"
            tab={tab}
            onTab={setTab}
            advancedCount={countToPdfAdvanced(options)}
            help="Basic covers fonts and picture quality. Advanced picks pages, comments, bookmarks, accessibility, PDF/A for archiving, a watermark and a password."
            onReset={() => {
              setOptions({ ...DEFAULT_TO_PDF })
              notify({
                kind: 'info',
                id: 'to-pdf-reset',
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
          id="to-pdf-files"
          title={`${items.length} ${items.length === 1 ? 'document' : 'documents'}`}
          help="Each document becomes its own PDF, named after it. LibreOffice does the converting, right here in your browser."
          onClear={() => {
            items.forEach((i) => i.result && URL.revokeObjectURL(i.result.url))
            setItems([])
            setMade(null)
          }}
          busy={busy}
          footer={
            progress ?? (
              <>
                {made && !upToDate && done.length > 0 && (
                  <StaleNote>Files, fonts or settings changed. Convert again to update.</StaleNote>
                )}
                {upToDate ? (
                  <>
                    <DownloadButton
                      files={done.map((i) => ({ name: i.result!.name, blob: i.result!.blob }))}
                      zipName="boxy-pdfs.zip"
                    />
                    <button
                      type="button"
                      className={`${secondaryButton} w-full`}
                      onClick={() => void run()}
                    >
                      <RefreshCw aria-hidden="true" className="size-4" />
                      Convert again
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={`${primaryButton} w-full`}
                    onClick={() => void run()}
                    disabled={waiting.length === 0}
                  >
                    <FileOutput aria-hidden="true" className="size-4" />
                    {items.length === 1
                      ? 'Convert to PDF'
                      : `Convert ${items.length} documents to PDF`}
                  </button>
                )}
                {downloadNote && <p className="text-xs text-ink-3">{downloadNote}</p>}
              </>
            )
          }
        >
          <ul className="divide-y divide-line">
            {items.map((it) => (
              <li key={it.id} className="flex items-start gap-3 px-4 py-3">
                {it.result && it.state === 'done' ? (
                  <PdfThumb
                    file={it.result.file}
                    width={48}
                    className="size-14 shrink-0 rounded-lg border border-line p-1"
                  />
                ) : (
                  <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-lg border border-line bg-sunken text-ink-3">
                    <FileCheck2 aria-hidden="true" className="size-6" />
                  </span>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium" title={it.file.name}>
                    {it.file.name}
                  </p>
                  {it.state === 'waiting' && (
                    <p className="text-xs text-ink-2">{formatBytes(it.file.size)}</p>
                  )}
                  {it.state === 'converting' && (
                    <p className="text-xs text-ink-3" role="status">
                      Converting…
                    </p>
                  )}
                  {it.state === 'done' && it.result && (
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
                      <span>
                        {it.result.pages} {it.result.pages === 1 ? 'page' : 'pages'} ·{' '}
                        {formatBytes(it.result.blob.size)}
                      </span>
                      <a
                        href={it.result.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-accent-text underline-offset-2 hover:underline"
                      >
                        Open
                        <ExternalLink aria-hidden="true" className="size-3" />
                      </a>
                    </p>
                  )}
                  {it.state === 'error' && (
                    <p className="mt-0.5 rounded-md bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
                      {it.error}
                    </p>
                  )}
                  {it.state === 'locked' && (
                    <UnlockForm
                      fileName={it.file.name}
                      what="document"
                      wrong={it.wrong}
                      busy={busy}
                      onUnlock={(password) => {
                        patch(it.id, { password, state: 'waiting' })
                        retry.current = [it.id]
                      }}
                    />
                  )}
                </div>
                <RemoveButton
                  name={it.file.name}
                  disabled={busy}
                  onClick={() => {
                    if (it.result) URL.revokeObjectURL(it.result.url)
                    setItems((prev) => prev.filter((p) => p.id !== it.id))
                  }}
                />
              </li>
            ))}
          </ul>
        </SidePanel>
      }
    />
  )
}
