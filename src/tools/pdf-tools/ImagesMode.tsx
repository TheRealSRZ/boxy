import { PDFDocument } from '@cantoo/pdf-lib'
import { ArrowDownAZ, Download, FilePlus2, RefreshCw, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { Field, Section } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { dedupeNames, downloadBlob } from '../../lib/download'
import { formatBytes } from '../../lib/format'
import { IMAGE_ACCEPT, inputKind } from '../../lib/imageFile'
import {
  colourInput,
  inputClass,
  primaryButton,
  secondaryButton,
  smallButton,
} from '../../lib/formStyles'
import {
  Choices,
  DocDetailsSection,
  FileNameField,
  ProtectSection,
  RemoveButton,
} from '../../components/Controls'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { PagePreview } from './components/PagePreview'
import { SortableList } from './components/SortableList'
import { moveItem } from './lib/list'
import {
  addImagePage,
  countImagesAdvanced,
  DEFAULT_IMAGES_OPTIONS,
  type ImagesOptions,
} from './lib/images'
import { baseName, safeFileName } from '../../lib/pages'
import { applyDocInfo, PAPER, type PaperId } from '../../lib/pdfDoc'
import { prepareImage } from './lib/prepareImage'
import { imagesPresets, keepPassword } from './presets'

interface Item {
  id: number
  file: File
}

interface Made {
  files: { name: string; blob: Blob; pages: number }[]
  options: ImagesOptions
  items: Item[]
}

/** Kinds an <img> can show without converting */
const SHOWABLE = new Set(['jpeg', 'png', 'webp', 'avif', 'gif', 'bmp', 'svg', 'ico'])

let nextId = 1

function Thumb({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null)
  const kind = inputKind(file.name, file.type)
  useEffect(() => {
    if (!SHOWABLE.has(kind)) return
    const url = URL.createObjectURL(file)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file, kind])
  return (
    <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sunken">
      {SHOWABLE.has(kind) ? (
        <img
          ref={ref}
          alt=""
          className="size-full object-cover"
          onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
        />
      ) : (
        <span className="text-xs font-semibold text-ink-3">{kind.toUpperCase()}</span>
      )}
    </span>
  )
}

const PAPER_IDS = ['a4', 'letter', 'legal', 'a3', 'a5'] as const

export function ImagesMode() {
  const notify = useToast()
  const [items, setItems] = useState<Item[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [options, setOptions] = useState<ImagesOptions>(DEFAULT_IMAGES_OPTIONS)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const stopped = useRef(false)

  const set = <K extends keyof ImagesOptions>(key: K, value: ImagesOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))

  const selectedItem = items.find((i) => i.id === selected) ?? items[0]
  const upToDate = made && made.options === options && made.items === items
  const outName = `${safeFileName(options.fileName.trim() || 'images', 'images')}.pdf`
  const fitsPicture = options.pageSize === 'image'
  const basicSize =
    options.pageSize === 'a4' || options.pageSize === 'letter' || options.pageSize === 'image'
      ? options.pageSize
      : 'other'

  function add(files: File[]) {
    const added = files.map((file) => ({ id: nextId++, file }))
    setItems((prev) => [...prev, ...added])
    if (selected === null && added[0]) setSelected(added[0].id)
  }

  async function run() {
    stopped.current = false
    const list = items
    const used = options
    setProgress({ done: 0, total: list.length })
    const failed: { name: string; error: string }[] = []
    const files: Made['files'] = []
    try {
      let doc = await PDFDocument.create()
      let pages = 0
      const names = dedupeNames(list.map((i) => `${safeFileName(baseName(i.file.name))}.pdf`))
      for (let i = 0; i < list.length; i++) {
        if (stopped.current) break
        try {
          await addImagePage(doc, await prepareImage(list[i].file, used), used)
          pages++
        } catch (e) {
          failed.push({
            name: list[i].file.name,
            error: e instanceof Error && e.message ? e.message : "This picture couldn't be added.",
          })
        }
        if (used.output === 'each' && pages > 0) {
          applyDocInfo(doc, used.info)
          const bytes = await doc.save()
          files.push({ name: names[i], blob: pdfBlob(bytes), pages })
          doc = await PDFDocument.create()
          pages = 0
        }
        setProgress({ done: i + 1, total: list.length })
        await new Promise((r) => setTimeout(r, 0))
      }
      if (used.output === 'one' && pages > 0) {
        applyDocInfo(doc, used.info)
        files.push({ name: outName, blob: pdfBlob(await doc.save()), pages })
      }
    } catch (e) {
      notify({
        kind: 'error',
        id: 'images-pdf',
        title: "Couldn't make the PDF",
        detail:
          e instanceof Error && e.message
            ? e.message
            : 'Your browser may be low on memory. Try fewer pictures, or turn on Make the file smaller under Advanced.',
      })
    } finally {
      setProgress(null)
    }
    if (files.length) setMade({ files, options: used, items: list })
    if (stopped.current)
      notify({
        kind: 'info',
        id: 'images-pdf-stop',
        title: 'Stopped',
        detail:
          'Pictures done so far are in the PDF. Press the button again to make it with all of them.',
      })
    if (failed.length)
      notify({
        kind: 'error',
        id: 'images-pdf-failed',
        title: `${failed.length} ${failed.length === 1 ? "picture wasn't" : "pictures weren't"} added`,
        detail: (
          <ul className="mt-1 space-y-0.5">
            {failed.slice(0, 3).map((f) => (
              <li key={f.name}>
                <span className="font-medium text-ink">{f.name}</span>: {f.error}
              </li>
            ))}
            {failed.length > 3 && <li>…and {failed.length - 3} more.</li>}
          </ul>
        ),
      })
  }

  const picker = (
    <DropZone
      onFiles={add}
      accept={IMAGE_ACCEPT}
      hint="JPG, PNG, WebP, HEIC, TIFF, GIF, BMP, AVIF or SVG"
      compact={items.length > 0}
    />
  )
  if (items.length === 0) return picker

  const basic = (
    <>
      <Section
        title="Page size"
        help="Picture size makes each page exactly as big as its picture, with nothing around it. A paper size suits printing and sharing. More sizes are under Advanced."
      >
        <Choices
          label="Page size"
          name="images-size"
          value={basicSize}
          onChange={(v) => v !== 'other' && set('pageSize', v)}
          columns="grid-cols-2 sm:grid-cols-4"
          choices={[
            { id: 'a4', label: 'A4', note: '210 × 297 mm' },
            { id: 'letter', label: 'Letter', note: '8.5 × 11 in' },
            { id: 'image', label: 'Picture size', note: 'Page fits the picture' },
            // A size picked under Advanced shows here too
            ...(basicSize === 'other'
              ? [
                  {
                    id: 'other' as const,
                    label:
                      options.pageSize === 'custom'
                        ? 'Custom'
                        : PAPER[options.pageSize as PaperId].label,
                    note: 'Set under Advanced',
                  },
                ]
              : []),
          ]}
        />
        <Choices
          label="Orientation"
          name="images-orientation"
          value={options.orientation}
          onChange={(v) => set('orientation', v)}
          help="Automatic turns the page sideways for wide pictures, so they fill more of it."
          choices={(['auto', 'portrait', 'landscape'] as const).map((id) => ({
            id,
            label: { auto: 'Automatic', portrait: 'Portrait', landscape: 'Landscape' }[id],
            unavailable: fitsPicture ? 'Set by the picture' : undefined,
          }))}
        />
        <Choices
          label="Margins"
          name="images-margin"
          value={options.margin}
          onChange={(v) => set('margin', v)}
          help="Space between the picture and the edge of the page. Printers often can't print right up to the edge, so a small margin keeps all of the picture."
          choices={[
            { id: 'none', label: 'None' },
            { id: 'small', label: 'Small', note: '10 mm' },
            { id: 'large', label: 'Large', note: '20 mm' },
            ...(options.margin === 'custom'
              ? [{ id: 'custom' as const, label: 'Custom', note: `${options.customMargin} mm` }]
              : []),
          ]}
          columns="grid-cols-3"
        />
      </Section>
      <Section title="Save as">
        <FileNameField
          value={options.fileName}
          onChange={(v) => set('fileName', v)}
          hint={
            options.output === 'each'
              ? 'Making one PDF per picture (under Advanced), each named after its picture.'
              : `Saves as ${outName}`
          }
        />
      </Section>
    </>
  )

  const advanced = (
    <>
      <Section title="Page">
        <Field label="Page size">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={options.pageSize}
              onChange={(e) => set('pageSize', e.target.value as ImagesOptions['pageSize'])}
            >
              <option value="image">Picture size</option>
              {PAPER_IDS.map((p) => (
                <option key={p} value={p}>
                  {PAPER[p].label}
                </option>
              ))}
              <option value="custom">Custom size</option>
            </select>
          )}
        </Field>
        <Field
          label="Page colour"
          help="Shows in the margins and behind see-through parts of a picture."
        >
          {(id) => (
            <div className="flex items-center gap-2">
              <input
                id={id}
                type="color"
                className={colourInput}
                value={options.background}
                onChange={(e) => set('background', e.target.value)}
              />
              <button
                type="button"
                className={smallButton}
                disabled={options.background.toLowerCase() === '#ffffff'}
                onClick={() => set('background', '#ffffff')}
              >
                Use white
              </button>
            </div>
          )}
        </Field>
        {options.pageSize === 'custom' && (
          <>
            <Field label="Width (mm)">
              {(id) => (
                <NumberInput
                  id={id}
                  name="Width"
                  value={options.customWidth}
                  onChange={(v) => set('customWidth', v)}
                  fallback={210}
                  min={10}
                  max={5000}
                />
              )}
            </Field>
            <Field label="Height (mm)">
              {(id) => (
                <NumberInput
                  id={id}
                  name="Height"
                  value={options.customHeight}
                  onChange={(v) => set('customHeight', v)}
                  fallback={297}
                  min={10}
                  max={5000}
                />
              )}
            </Field>
          </>
        )}
        <Field label="Margin (mm)" hint="Replaces the margin choice under Basic.">
          {(id) => (
            <NumberInput
              id={id}
              name="Margin"
              value={
                options.margin === 'custom'
                  ? options.customMargin
                  : { none: 0, small: 10, large: 20, custom: 0 }[options.margin]
              }
              onChange={(v) => setOptions((o) => ({ ...o, margin: 'custom', customMargin: v }))}
              fallback={10}
              min={0}
              max={200}
            />
          )}
        </Field>
      </Section>

      <Section
        title="Picture placement"
        help="Ignored when the page is the size of the picture, since the picture then fills it exactly."
      >
        <Choices
          label="Placement"
          name="images-fit"
          value={options.fit}
          onChange={(v) => set('fit', v)}
          columns="grid-cols-2"
          choices={[
            {
              id: 'contain',
              label: 'Show the whole picture',
              note: 'Space may be left around it',
              unavailable: fitsPicture ? 'Not used with picture size' : undefined,
            },
            {
              id: 'cover',
              label: 'Fill the page',
              note: 'Edges may be cut off',
              unavailable: fitsPicture ? 'Not used with picture size' : undefined,
            },
          ]}
        />
      </Section>

      <Section
        title="File size"
        help="JPG and PNG files normally go in untouched, so nothing is lost. Making the file smaller saves every picture again as JPG, shrinking big ones. See-through parts are filled with the page colour."
      >
        <div className="sm:col-span-2">
          <label className="inline-flex cursor-pointer items-start gap-2.5 py-0.5 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0 cursor-pointer"
              checked={options.compress}
              onChange={(e) => set('compress', e.target.checked)}
            />
            <span>Make the file smaller</span>
          </label>
        </div>
        {options.compress && (
          <>
            <Field
              label={`Quality: ${options.quality}`}
              hint="Lower is smaller. 70 to 85 looks fine for most photos."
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
            <Field
              label="Longest side (px)"
              hint="Bigger pictures are shrunk to this. 2000 prints well on A4."
            >
              {(id) => (
                <NumberInput
                  id={id}
                  name="Longest side"
                  value={options.maxSide}
                  onChange={(v) => set('maxSide', v)}
                  fallback={2000}
                  min={200}
                  max={10000}
                />
              )}
            </Field>
          </>
        )}
      </Section>

      <Section title="Output">
        <Choices
          label="Make"
          name="images-output"
          value={options.output}
          onChange={(v) => set('output', v)}
          columns="grid-cols-2"
          choices={[
            { id: 'one', label: 'One PDF', note: 'A page per picture' },
            { id: 'each', label: 'A PDF per picture', note: 'Named after each picture' },
          ]}
        />
      </Section>

      <DocDetailsSection info={options.info} onChange={(info) => set('info', info)} />
      <ProtectSection
        password={options.info.password}
        onChange={(password) => set('info', { ...options.info, password })}
      />
      <PresetsPanel
        store={imagesPresets}
        options={options}
        onLoad={(o) => setOptions(keepPassword(o, options))}
        description="Save your page settings to use again."
      />
    </>
  )

  const doneFiles = upToDate ? made.files : null

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix="images"
            tab={tab}
            onTab={setTab}
            advancedCount={countImagesAdvanced(options)}
            help="Basic covers the page size, orientation and margins. Advanced adds more paper sizes, a custom size, page colour, filling the page, a smaller file, one PDF per picture, document details and a password."
            onReset={() => {
              setOptions(DEFAULT_IMAGES_OPTIONS)
              notify({
                kind: 'info',
                id: 'images-reset',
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
          id="images-files"
          title={`${items.length} ${items.length === 1 ? 'picture' : 'pictures'}`}
          help="Each picture becomes a page, in this order. Press a picture to preview its page. Drag the handle, or use the arrows, to change the order."
          onClear={() => {
            setItems([])
            setMade(null)
            setSelected(null)
          }}
          busy={progress !== null}
          top={
            <>
              {selectedItem && <PagePreview file={selectedItem.file} options={options} />}
              <button
                type="button"
                className={smallButton}
                onClick={() =>
                  setItems((prev) =>
                    prev
                      .slice()
                      .sort((a, b) =>
                        a.file.name.localeCompare(b.file.name, undefined, { numeric: true }),
                      ),
                  )
                }
              >
                <ArrowDownAZ aria-hidden="true" className="size-4" />
                Sort by name
              </button>
            </>
          }
          footer={
            progress ? (
              <>
                <ProgressBar
                  label={`Adding picture ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`}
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
                  {doneFiles.length === 1
                    ? `${doneFiles[0].name} · ${doneFiles[0].pages} ${doneFiles[0].pages === 1 ? 'page' : 'pages'} · ${formatBytes(doneFiles[0].blob.size)}`
                    : `${doneFiles.length} PDFs · ${formatBytes(doneFiles.reduce((s, f) => s + f.blob.size, 0))}`}
                </p>
                <DownloadButton files={doneFiles} zipName="pictures-as-pdf.zip" />
                {doneFiles.length > 1 && (
                  <ul className="max-h-32 space-y-0.5 overflow-y-auto text-sm">
                    {doneFiles.map((f) => (
                      <li key={f.name} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate" title={f.name}>
                          {f.name}
                        </span>
                        <button
                          type="button"
                          className="inline-flex size-8 items-center justify-center rounded-md text-accent-text hover:bg-accent-soft"
                          aria-label={`Download ${f.name}`}
                          title="Download"
                          onClick={() => downloadBlob(f.blob, f.name)}
                        >
                          <Download aria-hidden="true" className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className={`${secondaryButton} w-full`} onClick={run}>
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Make again
                </button>
              </>
            ) : (
              <>
                {made && (
                  <StaleNote>
                    Pictures or settings changed since the last PDF. Make it again to update.
                  </StaleNote>
                )}
                <button type="button" className={`${primaryButton} w-full`} onClick={run}>
                  <FilePlus2 aria-hidden="true" className="size-4" />
                  {options.output === 'each' && items.length > 1
                    ? `Make ${items.length} PDFs`
                    : 'Make PDF'}
                </button>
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
            rowClass={(i) =>
              i.id === selectedItem?.id ? 'bg-accent-soft shadow-[inset_3px_0_0_var(--accent)]' : ''
            }
            actions={(item) => (
              <RemoveButton
                name={item.file.name}
                disabled={progress !== null}
                onClick={() => {
                  setItems((prev) => prev.filter((i) => i.id !== item.id))
                  if (selected === item.id) setSelected(null)
                }}
              />
            )}
          >
            {(item, index) => (
              <button
                type="button"
                onClick={() => setSelected(item.id)}
                aria-pressed={item.id === selectedItem?.id}
                aria-label={`Preview page ${index + 1}, ${item.file.name}`}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Thumb file={item.file} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block truncate font-medium" title={item.file.name}>
                    {item.file.name}
                  </span>
                  <span className="block text-xs text-ink-2">
                    Page {index + 1} · {formatBytes(item.file.size)}
                  </span>
                </span>
              </button>
            )}
          </SortableList>
        </SidePanel>
      }
    />
  )
}

function pdfBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}
