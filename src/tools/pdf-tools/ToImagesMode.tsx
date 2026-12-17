import { Download, Images, RefreshCw, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { Check, Field, Section } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { dedupeNames, downloadFiles } from '../../lib/download'
import { formatBytes } from '../../lib/format'
import { primaryButton, secondaryButton } from '../../lib/formStyles'
import { Choices, PatternField, RemoveButton } from '../../components/Controls'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { PageListInput, PdfRowInfo } from './components/PdfRow'
import { usePdfFiles, type PdfItem } from './components/usePdfFiles'
import { pagesOrAll } from '../../lib/pages'
import { openDoc, renderPage } from '../../lib/pdfjs'
import {
  countToImagesAdvanced,
  DEFAULT_TO_IMAGES_OPTIONS,
  DPI_CHOICES,
  IMAGE_FORMATS,
  imageName,
  pageScale,
  type ImageFormat,
  type ToImagesOptions,
} from './lib/toImages'
import { toImagesPresets } from './presets'

type Result = { images: { name: string; blob: Blob }[]; capped: boolean } | { error: string }

interface Made {
  results: Map<number, Result>
  options: ToImagesOptions
  items: PdfItem[]
}

const NAME_TOKENS = [
  { token: '{name}', label: 'the PDF name' },
  { token: '{page}', label: 'the page number' },
  { token: '{pages}', label: 'the page count' },
]

/** Can this browser save WebP from a canvas? (Safari can't) */
function canWriteWebp(): Promise<boolean> {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  return new Promise((resolve) => c.toBlob((b) => resolve(b?.type === 'image/webp'), 'image/webp'))
}

function toBlob(canvas: HTMLCanvasElement, o: ToImagesOptions): Promise<Blob> {
  const f = IMAGE_FORMATS[o.format]
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Your browser ran out of memory for this page.'))),
      f.mime,
      f.lossy ? o.quality / 100 : undefined,
    ),
  )
}

/** Shades of grey, done by hand because Safari has no canvas filters */
function makeGrey(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])
    d[i] = d[i + 1] = d[i + 2] = y
  }
  ctx.putImageData(img, 0, 0)
}

export function ToImagesMode() {
  const notify = useToast()
  const { items, add, unlock, remove, clear } = usePdfFiles(notify)
  const [options, setOptions] = useState<ToImagesOptions>(DEFAULT_TO_IMAGES_OPTIONS)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [webp, setWebp] = useState<boolean | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number; file: string } | null>(
    null,
  )
  const [made, setMade] = useState<Made | null>(null)
  const [firstSize, setFirstSize] = useState<{ w: number; h: number } | null>(null)
  const stopped = useRef(false)

  const set = <K extends keyof ToImagesOptions>(key: K, value: ToImagesOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))

  useEffect(() => {
    void canWriteWebp().then(setWebp)
  }, [])

  const ready = items.filter((i) => i.state === 'ready')
  const first = ready[0]

  // The size of the first page, to show how big the images will be
  useEffect(() => {
    if (!first) return
    let live = true
    openDoc(first.file, first.password)
      .then((d) => d.getPage(1))
      .then((p) => {
        const v = p.getViewport({ scale: 1 })
        if (live) setFirstSize({ w: v.width, h: v.height })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [first])

  const estimate = firstSize ? pageScale(firstSize.w, firstSize.h, options) : null
  const upToDate = made && made.options === options && made.items === items
  const results = upToDate ? made.results : null
  const totalPages = ready.reduce((s, i) => {
    const p = pagesOrAll(options.pages, i.pages)
    return s + (typeof p === 'string' ? 0 : p.length)
  }, 0)

  const allImages = useMemo(() => {
    if (!results) return []
    const flat = items.flatMap((i) => {
      const r = results.get(i.id)
      return r && 'images' in r ? r.images : []
    })
    const names = dedupeNames(flat.map((f) => f.name))
    return flat.map((f, i) => ({ name: names[i], blob: f.blob }))
  }, [items, results])

  async function run() {
    if (items.some((i) => i.state === 'reading')) {
      notify({
        kind: 'info',
        id: 'to-images',
        title: 'Still opening some files',
        detail: 'Try again in a moment.',
      })
      return
    }
    if (ready.length === 0) {
      notify({
        kind: 'warning',
        id: 'to-images',
        title: 'No PDFs to convert yet',
        detail: 'Unlock the files that need a password, or add another PDF.',
      })
      return
    }
    stopped.current = false
    const used = options
    const list = items
    const next = new Map<number, Result>()
    const total = totalPages
    let done = 0
    let capped = 0
    setProgress({ done, total, file: '' })
    for (const item of list) {
      if (stopped.current) break
      if (item.state !== 'ready') continue
      const pages = pagesOrAll(used.pages, item.pages)
      if (typeof pages === 'string') {
        next.set(item.id, { error: pages })
        continue
      }
      const images: { name: string; blob: Blob }[] = []
      let wasCapped = false
      try {
        const doc = await openDoc(item.file, item.password)
        for (const index of pages) {
          if (stopped.current) break
          setProgress({ done, total, file: item.file.name })
          const page = await doc.getPage(index + 1)
          const base = page.getViewport({ scale: 1 })
          const size = pageScale(base.width, base.height, used)
          wasCapped ||= size.capped
          const canvas = await renderPage(page, {
            scale: size.scale,
            transparent: used.transparent && IMAGE_FORMATS[used.format].alpha,
            annotations: used.annotations,
          })
          if (used.grayscale) makeGrey(canvas)
          images.push({
            name: imageName(used.namePattern, item.file.name, index + 1, item.pages, used.format),
            blob: await toBlob(canvas, used),
          })
          // Free the canvas and the page's memory before the next one
          canvas.width = canvas.height = 0
          page.cleanup()
          done++
        }
        next.set(item.id, { images, capped: wasCapped })
        if (wasCapped) capped++
      } catch (e) {
        next.set(item.id, {
          error:
            e instanceof Error && e.message
              ? e.message
              : "This PDF couldn't be turned into images.",
        })
      }
    }
    setProgress(null)
    setMade({ results: next, options: used, items: list })
    report(list, next, capped)
  }

  function report(list: PdfItem[], done: Map<number, Result>, capped: number) {
    const errors = list.flatMap((it) => {
      const r = done.get(it.id)
      return r && 'error' in r ? [{ name: it.file.name, error: r.error }] : []
    })
    if (stopped.current)
      notify({
        kind: 'info',
        id: 'to-images-stop',
        title: 'Stopped',
        detail: 'Pages done so far can be downloaded. Convert again to do them all.',
      })
    if (errors.length)
      notify({
        kind: 'error',
        id: 'to-images-errors',
        title: `${errors.length} ${errors.length === 1 ? "PDF wasn't" : "PDFs weren't"} converted`,
        detail: (
          <ul className="mt-1 space-y-0.5">
            {errors.slice(0, 3).map((e) => (
              <li key={e.name}>
                <span className="font-medium text-ink">{e.name}</span>: {e.error}
              </li>
            ))}
            {errors.length > 3 && <li>…and {errors.length - 3} more, marked in the list.</li>}
          </ul>
        ),
      })
    if (capped)
      notify({
        kind: 'warning',
        id: 'to-images-capped',
        title: 'Some pages were made smaller',
        detail:
          'At that size the images would be too big for a browser to draw, so they were saved at the largest size that works.',
      })
  }

  const picker = (
    <DropZone
      onFiles={(files) => void add(files)}
      accept="application/pdf,.pdf"
      hint="PDF files"
      compact={items.length > 0}
    />
  )
  if (items.length === 0) return picker

  const lossy = IMAGE_FORMATS[options.format].lossy
  const customSize =
    options.sizeMode === 'width' || !(DPI_CHOICES as readonly number[]).includes(options.dpi)

  const basic = (
    <>
      <Section
        title="Save pages as"
        help="JPG is small and opens anywhere, best for scans and photos. PNG keeps text and lines perfectly sharp but is larger. WebP is smaller than both."
      >
        <Choices<ImageFormat>
          label="Image format"
          name="to-images-format"
          value={options.format}
          onChange={(v) => set('format', v)}
          choices={[
            { id: 'jpeg', label: 'JPG', note: 'Small, opens anywhere' },
            { id: 'png', label: 'PNG', note: 'Sharpest text, larger' },
            {
              id: 'webp',
              label: 'WebP',
              note: 'Smallest, for the web',
              unavailable: webp === false ? "This browser can't save it" : undefined,
            },
          ]}
        />
        {lossy && (
          <Field
            label={`Quality: ${options.quality}`}
            hint="Lower is smaller. 80 to 90 keeps text crisp."
          >
            {(id) => (
              <input
                id={id}
                type="range"
                min={30}
                max={100}
                value={options.quality}
                onChange={(e) => set('quality', Number(e.target.value))}
                className="h-6 w-full cursor-pointer accent-accent"
              />
            )}
          </Field>
        )}
      </Section>
      <Section
        title="Resolution"
        help="DPI is dots per inch. An A4 page at 150 DPI is about 1240 × 1754 pixels. Higher looks sharper when zoomed in or printed, but files are bigger and take longer."
      >
        <Choices<number>
          label="Resolution"
          name="to-images-dpi"
          value={options.sizeMode === 'dpi' ? options.dpi : -1}
          onChange={(v) => setOptions((o) => ({ ...o, dpi: v, sizeMode: 'dpi' }))}
          columns="grid-cols-3"
          choices={[
            { id: 72, label: 'Screen', note: '72 DPI, small files' },
            { id: 150, label: 'Standard', note: '150 DPI, sharp' },
            { id: 300, label: 'Print', note: '300 DPI, large files' },
          ]}
        />
        {customSize && (
          <p className="text-sm text-ink-2 sm:col-span-2">
            Using {options.sizeMode === 'width' ? `${options.width} px wide` : `${options.dpi} DPI`}
            , set under Advanced.
          </p>
        )}
      </Section>
      <Section title="Pages">
        <div className="sm:col-span-2">
          <Field
            label="Pages to save"
            hint="Leave empty for every page, or type some, like 1-3, 5 or odd."
          >
            {(id) => (
              <PageListInput
                id={id}
                value={options.pages}
                onChange={(v) => set('pages', v)}
                pages={Math.max(0, ...ready.map((i) => i.pages))}
                placeholder="All pages"
              />
            )}
          </Field>
        </div>
      </Section>
    </>
  )

  const advanced = (
    <>
      <Section
        title="Exact size"
        help="Set any DPI, or make every image the same width in pixels whatever the page size. Very large sizes are reduced to what browsers can draw."
      >
        <Choices
          label="Size by"
          name="to-images-size-mode"
          value={options.sizeMode}
          onChange={(v) => set('sizeMode', v)}
          columns="grid-cols-2"
          choices={[
            { id: 'dpi', label: 'Dots per inch', note: 'Keeps page sizes in proportion' },
            { id: 'width', label: 'Width in pixels', note: 'Every image the same width' },
          ]}
        />
        {options.sizeMode === 'dpi' ? (
          <Field label="DPI">
            {(id) => (
              <NumberInput
                id={id}
                name="DPI"
                value={options.dpi}
                onChange={(v) => set('dpi', v)}
                fallback={150}
                min={30}
                max={1200}
              />
            )}
          </Field>
        ) : (
          <Field label="Width (px)">
            {(id) => (
              <NumberInput
                id={id}
                name="Width"
                value={options.width}
                onChange={(v) => set('width', v)}
                fallback={1600}
                min={50}
                max={16000}
              />
            )}
          </Field>
        )}
      </Section>
      <Section title="Look">
        <div className="space-y-2 sm:col-span-2">
          <Check
            label={
              IMAGE_FORMATS[options.format].alpha
                ? 'See-through background'
                : 'See-through background (PNG and WebP only)'
            }
            checked={options.transparent && IMAGE_FORMATS[options.format].alpha}
            onChange={(v) => set('transparent', v)}
            help="Leaves out the white paper, so only text and pictures remain. Useful for logos and diagrams."
          />
          <Check
            label="Include form fields, comments and stamps"
            checked={options.annotations}
            onChange={(v) => set('annotations', v)}
            help="Draws filled-in form answers, sticky notes and stamps as they appear in a PDF reader. Turn off to get only the page itself."
          />
          <Check
            label="Black and white (greyscale)"
            checked={options.grayscale}
            onChange={(v) => set('grayscale', v)}
          />
        </div>
      </Section>
      <Section title="Names">
        <PatternField
          value={options.namePattern}
          onChange={(v) => set('namePattern', v)}
          tokens={NAME_TOKENS}
          help="Page numbers get leading zeros (01, 02…) when a PDF has 10 pages or more, so files sort in page order."
          hint={`Example: ${imageName(options.namePattern, first?.file.name ?? 'report.pdf', 3, Math.max(12, first?.pages ?? 0), options.format)}`}
        />
      </Section>
      <PresetsPanel
        store={toImagesPresets}
        options={options}
        onLoad={setOptions}
        description="Save your format and size to use again."
      />
    </>
  )

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix="to-images"
            tab={tab}
            onTab={setTab}
            advancedCount={countToImagesAdvanced(options)}
            help="Basic covers the image format, resolution and which pages. Advanced adds an exact DPI or width, a see-through background, greyscale, file names and presets."
            onReset={() => {
              setOptions(DEFAULT_TO_IMAGES_OPTIONS)
              notify({
                kind: 'info',
                id: 'to-images-reset',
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
          id="to-images-files"
          title={`${items.length} ${items.length === 1 ? 'PDF' : 'PDFs'}${totalPages ? ` · ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}` : ''}`}
          help="Every chosen page of each PDF is saved as an image. Several images download together as a ZIP."
          onClear={() => {
            clear()
            setMade(null)
          }}
          busy={progress !== null}
          footer={
            progress ? (
              <>
                <ProgressBar
                  label={`Page ${Math.min(progress.done + 1, progress.total)} of ${progress.total}${progress.file ? ` · ${progress.file}` : ''}`}
                  value={(progress.done / Math.max(1, progress.total)) * 100}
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
            ) : results && allImages.length > 0 ? (
              <>
                <p className="text-sm text-ink-2" role="status">
                  {allImages.length} {allImages.length === 1 ? 'image' : 'images'} ·{' '}
                  {formatBytes(allImages.reduce((s, f) => s + f.blob.size, 0))}
                </p>
                <DownloadButton files={allImages} zipName="pdf-pages.zip" />
                <button type="button" className={`${secondaryButton} w-full`} onClick={run}>
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Convert again
                </button>
              </>
            ) : (
              <>
                {made && (
                  <StaleNote>
                    Files or settings changed since the last convert. Convert again to update.
                  </StaleNote>
                )}
                {estimate && (
                  <p className="text-sm text-ink-2">
                    Page 1 becomes {estimate.width} × {estimate.height} px
                    {estimate.capped ? ' (the largest a browser can draw)' : ''}.
                  </p>
                )}
                <button type="button" className={`${primaryButton} w-full`} onClick={run}>
                  <Images aria-hidden="true" className="size-4" />
                  {totalPages
                    ? `Save ${totalPages} ${totalPages === 1 ? 'page' : 'pages'} as ${IMAGE_FORMATS[options.format].label}`
                    : 'Convert'}
                </button>
              </>
            )
          }
        >
          <ol className="divide-y divide-line">
            {items.map((item) => {
              const r = results?.get(item.id)
              return (
                <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                  <PdfRowInfo
                    item={item}
                    onUnlock={(pw) => void unlock(item.id, pw)}
                    meta={
                      r ? (
                        'error' in r ? (
                          <p className="mt-0.5 rounded-md bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
                            {r.error}
                          </p>
                        ) : (
                          <p className="text-xs text-ink-2">
                            {r.images.length} {r.images.length === 1 ? 'image' : 'images'} ·{' '}
                            {formatBytes(r.images.reduce((s, f) => s + f.blob.size, 0))}
                            {r.capped && <span className="text-warn"> · made smaller</span>}
                          </p>
                        )
                      ) : undefined
                    }
                  />
                  {r && 'images' in r && r.images.length > 0 && (
                    <button
                      type="button"
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-accent-text hover:bg-accent-soft"
                      title="Download"
                      aria-label={`Download the images from ${item.file.name}`}
                      onClick={() =>
                        void downloadFiles(
                          r.images,
                          `${item.file.name.replace(/\.pdf$/i, '')}-pages.zip`,
                        )
                      }
                    >
                      <Download aria-hidden="true" className="size-4" />
                    </button>
                  )}
                  <RemoveButton
                    name={item.file.name}
                    onClick={() => remove(item.id)}
                    disabled={progress !== null}
                  />
                </li>
              )
            })}
          </ol>
        </SidePanel>
      }
    />
  )
}
