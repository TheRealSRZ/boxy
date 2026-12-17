import { Download, FileOutput, Info, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Choices, RemoveButton, UnlockForm } from '../../components/Controls'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { Check, Field, Section } from '../../components/Form'
import { HelpTip } from '../../components/HelpTip'
import { PdfThumb } from '../../components/PdfThumb'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { formatBytes } from '../../lib/format'
import { inputClass, primaryButton, secondaryButton } from '../../lib/formStyles'
import { pagesOrAll, parsePages } from '../../lib/pages'
import { closeDoc, loadPdfJs, openDoc, openForReading, PdfLockedError } from '../../lib/pdfjs'
import { encodeImage, regionRenderer } from './lib/browserImages'
import { pdfToDocx, type PdfToDocxReport } from './lib/pdf-to-docx'
import {
  countToDocxAdvanced,
  DEFAULT_TO_DOCX,
  docxName,
  FONT_CHOICES,
  type ToDocxOptions,
} from './lib/toDocx'
import { toDocxPresets } from './presets'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

interface Item {
  id: number
  file: File
  /** undefined while opening */
  pages?: number
  state: 'opening' | 'waiting' | 'converting' | 'done' | 'error' | 'locked'
  password?: string
  wrong?: boolean
  error?: string
  /** Pages read so far while converting */
  progress?: { done: number; total: number }
  result?: { blob: Blob; name: string; url: string; report: PdfToDocxReport }
}

let nextId = 1

export function ToDocxMode() {
  const notify = useToast()
  const [items, setItems] = useState<Item[]>([])
  const [options, setOptions] = useState<ToDocxOptions>(DEFAULT_TO_DOCX)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ options: ToDocxOptions; ids: string } | null>(null)
  const stop = useRef<AbortController | null>(null)

  const set = <K extends keyof ToDocxOptions>(key: K, value: ToDocxOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))

  const patch = useCallback((id: number, change: Partial<Item>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)))
  }, [])

  // Stop converting when leaving the page
  useEffect(() => () => stop.current?.abort(), [])

  function open(it: Item, password?: string) {
    openDoc(it.file, password)
      .then((doc) =>
        patch(it.id, { pages: doc.numPages, state: 'waiting', password, wrong: false }),
      )
      .catch((e: unknown) => {
        if (e instanceof PdfLockedError) patch(it.id, { state: 'locked', wrong: e.wrong })
        else patch(it.id, { state: 'error', error: "This file isn't a PDF, or it's damaged." })
      })
  }

  function addFiles(files: File[]) {
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
    if (pdfs.length < files.length)
      notify({
        kind: 'warning',
        id: 'to-docx-skip',
        title: `Skipped ${files.length - pdfs.length} ${files.length - pdfs.length === 1 ? 'file' : 'files'} that aren't PDFs`,
        detail: 'To turn a Word document into a PDF, use the Word to PDF tab.',
      })
    const fresh: Item[] = pdfs.map((file) => ({ id: nextId++, file, state: 'opening' }))
    setItems((prev) => [...prev, ...fresh])
    fresh.forEach((it) => open(it))
  }

  function remove(it: Item) {
    if (it.result) URL.revokeObjectURL(it.result.url)
    closeDoc(it.file)
    setItems((prev) => prev.filter((p) => p.id !== it.id))
  }

  const ready = items.filter((i) => i.state !== 'opening' && i.state !== 'locked')
  const done = items.filter((i) => i.state === 'done' && i.result)
  const idsKey = items.map((i) => `${i.id}:${i.password ?? ''}`).join(',')
  const upToDate =
    made !== null &&
    made.options === options &&
    made.ids === idsKey &&
    done.length === items.length &&
    items.length > 0

  // Checked against the longest PDF; each file is checked again when converting
  const most = Math.max(1, ...items.map((i) => i.pages ?? 1))
  const parsed = parsePages(options.pages, most)
  const rangeError = parsed.ok
    ? null
    : items.length > 1
      ? parsed.error.replace('this PDF has', 'the longest PDF has')
      : parsed.error

  async function run() {
    if (rangeError) {
      setTab('advanced')
      notify({
        kind: 'error',
        id: 'to-docx',
        title: 'Check the pages to convert',
        detail: rangeError,
      })
      return
    }
    const list = items.filter((i) => i.state !== 'opening' && i.state !== 'locked')
    if (!list.length) return
    const used = options
    const ids = idsKey
    const controller = new AbortController()
    stop.current = controller
    setBusy(true)
    try {
      const pdfjs = await loadPdfJs()
      for (const it of list) {
        if (controller.signal.aborted) break
        const nums = pagesOrAll(used.pages, it.pages ?? 1)
        if (typeof nums === 'string') {
          patch(it.id, { state: 'error', error: nums })
          continue
        }
        patch(it.id, {
          state: 'converting',
          error: undefined,
          progress: { done: 0, total: nums.length },
        })
        let reader: Awaited<ReturnType<typeof openForReading>> | null = null
        try {
          reader = await openForReading(it.file, it.password)
          const { bytes, report } = await pdfToDocx(
            reader.doc,
            nums.map((n) => n + 1),
            used,
            {
              OPS: pdfjs.OPS as unknown as Record<string, number>,
              encode: encodeImage,
              renderRegion: regionRenderer(reader.doc),
            },
            (d, total) => patch(it.id, { progress: { done: d, total } }),
            controller.signal,
          )
          const name = docxName(it.file.name)
          const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: DOCX })
          if (it.result) URL.revokeObjectURL(it.result.url)
          patch(it.id, {
            state: 'done',
            progress: undefined,
            result: { blob, name, url: URL.createObjectURL(blob), report },
          })
        } catch (e) {
          if (controller.signal.aborted) break
          console.error(e)
          patch(it.id, {
            state: 'error',
            progress: undefined,
            error:
              "This PDF couldn't be converted. It may be damaged, or too big for this browser's memory.",
          })
        } finally {
          reader?.close()
        }
      }
      if (!controller.signal.aborted) setMade({ options: used, ids })
    } catch (e) {
      console.error(e)
      notify({
        kind: 'error',
        id: 'to-docx',
        title: "Couldn't load the PDF reader",
        detail: 'Check your connection and try again.',
      })
    } finally {
      setItems((prev) =>
        prev.map((i) =>
          i.state === 'converting' ? { ...i, state: 'waiting', progress: undefined } : i,
        ),
      )
      setBusy(false)
      stop.current = null
    }
  }

  const picker = (
    <DropZone
      onFiles={addFiles}
      accept=".pdf,application/pdf"
      hint="PDF files, including ones made by Word, Google Docs or a scanner"
      compact={items.length > 0}
    />
  )

  if (items.length === 0)
    return (
      <div className="space-y-3">
        {picker}
        <Expectations />
      </div>
    )

  const basic = (
    <>
      <Section
        title="Layout"
        description="How closely the Word file should follow the PDF's pages."
      >
        <Choices
          label="Pages"
          name="to-docx-pages"
          value={options.pageBreaks ? 'same' : 'flow'}
          onChange={(v) => set('pageBreaks', v === 'same')}
          columns="grid-cols-1 sm:grid-cols-2"
          help="Same pages starts each PDF page on a new page, so it looks like the PDF. One flowing document joins the pages, which is easier to edit: paragraphs cut by a page end are joined again."
          choices={[
            { id: 'same', label: 'Same pages as the PDF', note: 'Looks like the original' },
            { id: 'flow', label: 'One flowing document', note: 'Easiest to edit' },
          ]}
        />
        <div className="sm:col-span-2">
          <Check
            label="Keep the PDF's line breaks"
            checked={options.keepLines}
            onChange={(v) => set('keepLines', v)}
            help="Off: lines of a paragraph are joined, so text rewraps when you edit it. On: every line ends where it did in the PDF, which suits poems, addresses and code, but makes editing harder."
          />
        </div>
      </Section>
      <Expectations />
    </>
  )

  const advanced = (
    <>
      <Section title="Pages">
        <Field
          label="Pages to convert"
          help="Like 1-3, 5, 8-end. Leave empty for the whole PDF."
          hint={rangeError ?? 'Leave empty for all pages.'}
        >
          {(id) => (
            <input
              id={id}
              className={inputClass}
              value={options.pages}
              placeholder="All pages"
              aria-invalid={rangeError ? true : undefined}
              onChange={(e) => set('pages', e.target.value)}
            />
          )}
        </Field>
      </Section>
      <Section
        title="What to rebuild"
        description="Turn something off if it comes out wrong for your PDF."
        help="Boxy works out the document's structure from where things sit on each page. If, say, a table turns out messy, turning Tables off gives plain text with tabs instead."
      >
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Check
            label="Headers and footers"
            checked={options.headersFooters}
            onChange={(v) => set('headersFooters', v)}
            help="Text repeated at the top or bottom of the pages becomes a real header or footer, and page numbers update by themselves. Off: it stays as normal text on each page."
          />
          <Check
            label="Tables"
            checked={options.tables}
            onChange={(v) => set('tables', v)}
            help="Tables drawn with lines become real tables, with merged cells, borders and shading. Tables without lines stay as text lined up with tabs."
          />
          <Check
            label="Bulleted and numbered lists"
            checked={options.lists}
            onChange={(v) => set('lists', v)}
            help="Bullets and numbers become real lists, so new items number themselves."
          />
          <Check
            label="Headings"
            checked={options.headings}
            onChange={(v) => set('headings', v)}
            help="Big or bold lines become Heading 1, 2 and 3, so Word and Google Docs show them in the outline and can make a table of contents."
          />
          <Check
            label="Pictures"
            checked={options.images}
            onChange={(v) => set('images', v)}
            help="Photos and logos are copied in. Scanned pages are always kept as pictures."
          />
          <Check
            label="Charts and diagrams as pictures"
            checked={options.drawings}
            onChange={(v) => set('drawings', v)}
            help="Charts, diagrams and shapes drawn in the PDF are saved as pictures, since Word can't edit them anyway. Off: they're left out."
          />
          <Check
            label="Text colours and highlights"
            checked={options.colors}
            onChange={(v) => set('colors', v)}
          />
          <Check
            label="Links"
            checked={options.links}
            onChange={(v) => set('links', v)}
            help="Web links in the PDF stay clickable."
          />
        </div>
      </Section>
      <Section title="Font">
        <Field
          label="Font"
          help="Keep the PDF's fonts uses the same font names, so Word or Google Docs shows them if they have them. Pick one font to use it for all text instead, like when a PDF uses fonts you don't have."
        >
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={options.font}
              onChange={(e) => set('font', e.target.value)}
            >
              <option value="">Keep the PDF's fonts</option>
              {FONT_CHOICES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Section>
      <PresetsPanel
        store={toDocxPresets}
        options={options}
        onLoad={setOptions}
        description="Save these settings to use again."
      />
    </>
  )

  const converting = items.find((i) => i.state === 'converting')
  const finished = items.filter((i) => i.state === 'done' || i.state === 'error').length

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix="to-docx"
            tab={tab}
            onTab={setTab}
            advancedCount={countToDocxAdvanced(options)}
            help="Basic picks how closely the pages follow the PDF. Advanced picks pages, what to rebuild (tables, lists, headings…) and the font."
            onReset={() => {
              setOptions({ ...DEFAULT_TO_DOCX })
              notify({
                kind: 'info',
                id: 'to-docx-reset',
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
          id="to-docx-files"
          title={`${items.length} ${items.length === 1 ? 'PDF' : 'PDFs'}`}
          help="Each PDF becomes its own Word document (.docx), named after it. It opens in Word, Google Docs, LibreOffice and Pages."
          onClear={() => {
            items.forEach((i) => {
              if (i.result) URL.revokeObjectURL(i.result.url)
              closeDoc(i.file)
            })
            setItems([])
            setMade(null)
          }}
          busy={busy}
          footer={
            busy ? (
              <>
                <ProgressBar
                  label={
                    converting?.progress
                      ? `Reading page ${Math.min(converting.progress.done + 1, converting.progress.total)} of ${converting.progress.total}${items.length > 1 ? ` (file ${finished + 1} of ${ready.length})` : ''}`
                      : 'Getting ready…'
                  }
                  value={
                    converting?.progress
                      ? (converting.progress.done / Math.max(1, converting.progress.total)) * 100
                      : undefined
                  }
                />
                <button
                  type="button"
                  className={`${secondaryButton} w-full`}
                  onClick={() => stop.current?.abort()}
                >
                  Stop
                </button>
              </>
            ) : (
              <>
                {made && !upToDate && done.length > 0 && (
                  <StaleNote>Files or settings changed. Convert again to update.</StaleNote>
                )}
                {upToDate ? (
                  <>
                    <DownloadButton
                      files={done.map((i) => ({ name: i.result!.name, blob: i.result!.blob }))}
                      zipName="boxy-word-documents.zip"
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
                    disabled={ready.length === 0}
                  >
                    <FileOutput aria-hidden="true" className="size-4" />
                    {ready.length > 1 ? `Convert ${ready.length} PDFs to Word` : 'Convert to Word'}
                  </button>
                )}
              </>
            )
          }
        >
          <ul className="divide-y divide-line">
            {items.map((it) => (
              <li key={it.id} className="flex items-start gap-3 px-4 py-3">
                <PdfThumb
                  file={it.file}
                  password={it.password}
                  width={48}
                  locked={it.state === 'locked'}
                  waiting={it.state === 'opening'}
                  className="size-14 shrink-0 rounded-lg border border-line p-1"
                />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium" title={it.file.name}>
                    {it.file.name}
                  </p>
                  {it.state === 'opening' && <p className="text-xs text-ink-3">Opening…</p>}
                  {it.state === 'waiting' && (
                    <p className="text-xs text-ink-2">
                      {it.pages} {it.pages === 1 ? 'page' : 'pages'} · {formatBytes(it.file.size)}
                    </p>
                  )}
                  {it.state === 'converting' && (
                    <p className="text-xs text-ink-3" role="status">
                      Converting…
                    </p>
                  )}
                  {it.state === 'done' && it.result && <Result result={it.result} />}
                  {it.state === 'error' && (
                    <p className="mt-0.5 rounded-md bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
                      {it.error}
                    </p>
                  )}
                  {it.state === 'locked' && (
                    <UnlockForm
                      fileName={it.file.name}
                      wrong={it.wrong}
                      busy={busy}
                      onUnlock={(password) => open(it, password)}
                    />
                  )}
                </div>
                <RemoveButton name={it.file.name} disabled={busy} onClick={() => remove(it)} />
              </li>
            ))}
          </ul>
        </SidePanel>
      }
    />
  )
}

function Result({ result }: { result: NonNullable<Item['result']> }) {
  const { report } = result
  const parts = [`${report.pages} ${report.pages === 1 ? 'page' : 'pages'}`]
  if (report.tables) parts.push(`${report.tables} ${report.tables === 1 ? 'table' : 'tables'}`)
  if (report.pictures)
    parts.push(`${report.pictures} ${report.pictures === 1 ? 'picture' : 'pictures'}`)
  parts.push(formatBytes(result.blob.size))
  const scans = report.scannedPages
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
        <span>{parts.join(' · ')}</span>
        <a
          href={result.url}
          download={result.name}
          className="inline-flex items-center gap-1 font-medium text-accent-text underline-offset-2 hover:underline"
        >
          Save
          <Download aria-hidden="true" className="size-3" />
        </a>
      </p>
      {scans.length > 0 && (
        <p className="mt-1 rounded-md bg-warn-soft px-2 py-1 text-xs text-ink ring-1 ring-warn-line">
          {scans.length === report.pages
            ? 'This looks like a scan, so the pages are pictures you can’t edit as text.'
            : `${scans.length === 1 ? 'Page' : 'Pages'} ${scans.join(', ')} ${scans.length === 1 ? 'looks' : 'look'} scanned, so ${scans.length === 1 ? 'it was' : 'they were'} kept as pictures.`}
        </p>
      )}
    </>
  )
}

/** What converts well and what doesn't, said up front */
function Expectations() {
  return (
    <aside
      aria-labelledby="to-docx-expect"
      className="rounded-xl border border-line bg-surface p-4 text-sm shadow-card sm:p-5"
    >
      <div className="mb-2 flex items-center gap-2">
        <Info aria-hidden="true" className="size-5 shrink-0 text-accent-text" />
        <h2 id="to-docx-expect" className="text-base font-semibold text-ink">
          What to expect
        </h2>
        <HelpTip label="About opening the file in Google Docs">
          <p>
            <b>Google Docs:</b> in Google Drive, choose New, then File upload, and pick the .docx.
            Then open it with Google Docs. To keep it as a Google Doc, choose File, then Save as
            Google Docs.
          </p>
          <p className="mt-2">
            Fonts Google Docs doesn't have, like Calibri, show as a similar font until you change
            them.
          </p>
        </HelpTip>
      </div>
      <p className="text-ink-2">
        A PDF stores where each letter sits, not paragraphs and tables, so Boxy rebuilds those. The
        result is close, but check it before sending it on.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="font-medium text-ink">Comes out well</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-2">
            <li>Text, fonts, sizes, bold, italic and colours</li>
            <li>Headings, lists and links</li>
            <li>Tables drawn with lines</li>
            <li>Headers, footers and page numbers</li>
            <li>Pictures and two-column pages</li>
          </ul>
        </div>
        <div>
          <p className="font-medium text-ink">Comes out approximately</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-2">
            <li>Tables without lines become text lined up with tabs</li>
            <li>Charts and diagrams become pictures</li>
            <li>Scanned pages stay pictures: there's no text recognition</li>
            <li>Line and page ends can move a little</li>
          </ul>
        </div>
      </div>
    </aside>
  )
}
