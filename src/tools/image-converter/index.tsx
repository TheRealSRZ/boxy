import { Download, RefreshCw, RotateCcw, Square, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { ProgressBar } from '../../components/ProgressBar'
import { HelpTip } from '../../components/HelpTip'
import { SettingsTabs, type SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { dedupeNames, downloadFiles } from '../../lib/download'
import { formatBytes } from '../../lib/format'
import {
  primaryButton as primary,
  secondaryButton as secondary,
  textButton,
} from '../../lib/formStyles'
import { AdvancedOptions } from './AdvancedOptions'
import { decodeImage } from '../../lib/imageDecode'
import { convert, encoderSupport, type Output } from './encode'
import { LivePreview } from './LivePreview'
import {
  ACCEPT,
  countImageAdvanced,
  DEFAULT_IMAGE_OPTIONS,
  inputKind,
  type EncodableFormat,
  type ImageOptions,
} from './logic'
import { Options } from './Options'

interface Item {
  id: number
  file: File
}

type Result = { outputs: Output[] } | { error: string }

/** Kinds the browser can show in an <img> without converting first */
const SHOWABLE = new Set(['jpeg', 'png', 'webp', 'avif', 'gif', 'bmp', 'svg', 'ico'])

/** Thumbnail from a Blob; the object URL is freed when the Blob changes */
function Thumb({ blob }: { blob: Blob }) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(blob)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return (
    <img
      ref={ref}
      alt=""
      className="size-full object-cover"
      onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
    />
  )
}

let nextId = 1

export default function ImageConverter() {
  const [items, setItems] = useState<Item[]>([])
  const [options, setOptions] = useState<ImageOptions>(DEFAULT_IMAGE_OPTIONS)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [support, setSupport] = useState<Record<EncodableFormat, boolean> | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [results, setResults] = useState<Map<number, Result>>(() => new Map())
  const [convertedWith, setConvertedWith] = useState<ImageOptions | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const cancelled = useRef(false)
  const notify = useToast()

  useEffect(() => {
    encoderSupport().then((can) => {
      setSupport(can)
      // If the starting format can't be written here, fall back to WebP or JPG
      setOptions((o) =>
        o.format !== 'keep' && !can[o.format] ? { ...o, format: can.webp ? 'webp' : 'jpeg' } : o,
      )
    })
  }, [])

  const selectedItem = items.find((i) => i.id === selected) ?? items[0]

  function add(files: File[]) {
    const added = files.map((file) => ({ id: nextId++, file }))
    setItems((prev) => [...prev, ...added])
    if (selected === null && added[0]) setSelected(added[0].id)
  }

  function remove(id: number) {
    setItems((prev) => prev.filter((i) => i.id !== id))
    setResults((prev) => {
      const next = new Map(prev)
      next.delete(id)
      return next
    })
    if (selected === id) setSelected(null)
  }

  function clear() {
    setItems([])
    setResults(new Map())
    setSelected(null)
    setConvertedWith(null)
  }

  async function run() {
    cancelled.current = false
    const list = items
    const next = new Map<number, Result>()
    setResults(next)
    setProgress({ done: 0, total: list.length })
    for (let i = 0; i < list.length; i++) {
      if (cancelled.current) break
      const { id, file } = list[i]
      try {
        const d = await decodeImage(file, options.advanced.ignoreOrientation)
        try {
          next.set(id, { outputs: await convert(file, d, options, i + 1) })
        } finally {
          d.close()
        }
      } catch (e) {
        next.set(id, {
          error: e instanceof Error && e.message ? e.message : "This image couldn't be converted.",
        })
      }
      setResults(new Map(next))
      setProgress({ done: i + 1, total: list.length })
      // Let the page repaint between images
      await new Promise((r) => setTimeout(r, 0))
    }
    setProgress(null)
    setConvertedWith(cancelled.current ? null : options)
    report(list, next)
  }

  /** One notification for the whole batch: what was stopped, failed or missed its target */
  function report(list: Item[], done: Map<number, Result>) {
    const errors = list.flatMap((it) => {
      const r = done.get(it.id)
      return r && 'error' in r ? [{ name: it.file.name, error: r.error }] : []
    })
    const missedTarget = list.filter((it) => {
      const r = done.get(it.id)
      return r && 'outputs' in r && r.outputs.some((o) => o.fits === false)
    }).length
    if (cancelled.current)
      notify({
        kind: 'info',
        id: 'image-run',
        title: `Stopped after ${done.size} of ${list.length}`,
        detail: 'Press Convert to start again.',
      })
    if (errors.length > 0)
      notify({
        kind: 'error',
        id: 'image-errors',
        title: `${errors.length} of ${list.length} ${list.length === 1 ? "image couldn't" : "images couldn't"} be converted`,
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
    if (missedTarget > 0)
      notify({
        kind: 'warning',
        id: 'image-target',
        title: `${missedTarget} ${missedTarget === 1 ? "image didn't" : "images didn't"} reach the target size`,
        detail:
          'They were saved at the lowest quality. Make them smaller under Basic to get closer.',
      })
  }

  // Every output, in list order, with clashing names made unique
  const outputs = useMemo(() => {
    const flat: { id: number; out: Output }[] = []
    for (const it of items) {
      const r = results.get(it.id)
      if (r && 'outputs' in r) for (const out of r.outputs) flat.push({ id: it.id, out })
    }
    const names = dedupeNames(flat.map((f) => f.out.name))
    return flat.map((f, i) => ({ ...f, name: names[i] }))
  }, [items, results])

  const failed = items.filter((it) => {
    const r = results.get(it.id)
    return r && 'error' in r
  }).length
  const missing = items.filter((it) => !results.has(it.id)).length
  const stale = convertedWith !== null && convertedWith !== options
  const upToDate = convertedWith !== null && !stale && missing === 0
  const inBytes = items.reduce((s, i) => s + i.file.size, 0)
  const outBytes = outputs.reduce((s, o) => s + o.out.blob.size, 0)

  const picker = (
    <section className="space-y-3">
      <DropZone
        onFiles={add}
        accept={ACCEPT}
        hint="JPG, PNG, WebP, AVIF, HEIC, TIFF, GIF, BMP, SVG or ICO"
        compact={items.length > 0}
      />
    </section>
  )

  if (items.length === 0) return picker

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-8">
        {picker}
        <section aria-labelledby="image-settings-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <h2 id="image-settings-heading" className="text-xl font-semibold">
                Settings
              </h2>
              <HelpTip label="About Basic and Advanced settings">
                Basic covers format, quality and size. Advanced adds cropping, colour changes,
                transparency, watermarks, several sizes at once and presets. Advanced settings stay
                on while you look at Basic; the badge counts them.
              </HelpTip>
            </div>
            <button
              type="button"
              onClick={() => {
                setOptions(DEFAULT_IMAGE_OPTIONS)
                notify({
                  kind: 'info',
                  id: 'image-reset',
                  title: 'Settings are back to the defaults',
                })
              }}
              className={textButton}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Reset settings
            </button>
          </div>
          <SettingsTabs
            tab={tab}
            onChange={setTab}
            advancedCount={countImageAdvanced(options.advanced)}
            idPrefix="image"
          />
          <div
            role="tabpanel"
            id={`image-panel-${tab}`}
            aria-labelledby={`image-tab-${tab}`}
            tabIndex={0}
            className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            {tab === 'basic' ? (
              <Options options={options} onChange={setOptions} support={support} />
            ) : (
              <AdvancedOptions
                options={options}
                onChange={setOptions}
                inputKinds={items.map((i) => inputKind(i.file.name, i.file.type))}
              />
            )}
          </div>
        </section>
      </div>

      {/* Stays in view while scrolling through the settings */}
      <aside className="lg:sticky lg:top-4">
        <section
          aria-labelledby="images-heading"
          className="flex max-h-[44rem] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:max-h-[calc(100dvh-2rem)]"
        >
          <div className="space-y-3 border-b border-line px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <h2 id="images-heading" className="text-lg font-semibold">
                  {items.length} {items.length === 1 ? 'image' : 'images'}
                </h2>
                <HelpTip label="About the preview">
                  The picture shows the selected image with your settings, updated as you change
                  them. Press a thumbnail to preview another image. Nothing is saved until you press
                  Convert.
                </HelpTip>
              </div>
              <button
                type="button"
                onClick={clear}
                disabled={progress !== null}
                className={`${textButton} hover:bg-danger-soft hover:text-danger`}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Clear all
              </button>
            </div>
            {selectedItem && support && (
              <LivePreview file={selectedItem.file} options={options} support={support} />
            )}
          </div>

          <ol className="min-h-24 flex-1 divide-y divide-line overflow-y-auto">
            {items.map((it) => (
              <Row
                key={it.id}
                item={it}
                result={results.get(it.id)}
                names={outputs.filter((o) => o.id === it.id)}
                selected={it.id === selectedItem?.id}
                onSelect={() => setSelected(it.id)}
                onRemove={() => remove(it.id)}
                busy={progress !== null}
                stale={stale}
              />
            ))}
          </ol>

          <div className="space-y-3 border-t border-line bg-sunken/60 px-4 py-3">
            {progress ? (
              <>
                <ProgressBar
                  label={`Converting ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`}
                  value={(progress.done / progress.total) * 100}
                />
                <button
                  type="button"
                  className={`${secondary} w-full`}
                  onClick={() => (cancelled.current = true)}
                >
                  <Square aria-hidden="true" className="size-4" />
                  Stop
                </button>
              </>
            ) : (
              <>
                {upToDate && outputs.length > 0 ? (
                  <>
                    <p className="text-sm text-ink-2" role="status">
                      {formatBytes(inBytes)} → {formatBytes(outBytes)}
                      {failed > 0 && (
                        <span className="text-danger"> · {failed} couldn't be converted</span>
                      )}
                    </p>
                    <DownloadButton
                      files={outputs.map((o) => ({ name: o.name, blob: o.out.blob }))}
                      zipName="converted-images.zip"
                    />
                    <button type="button" className={`${secondary} w-full`} onClick={run}>
                      <RefreshCw aria-hidden="true" className="size-4" />
                      Convert again
                    </button>
                  </>
                ) : (
                  <>
                    {(stale || (convertedWith !== null && missing > 0)) && (
                      <p
                        role="status"
                        className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-ink"
                      >
                        {stale
                          ? 'Settings changed since the last convert.'
                          : `${missing} new ${missing === 1 ? 'image' : 'images'} added.`}{' '}
                        Convert again to update the files.
                      </p>
                    )}
                    <button
                      type="button"
                      className={`${primary} w-full`}
                      onClick={run}
                      disabled={!support}
                    >
                      <Wand2 aria-hidden="true" className="size-4" />
                      Convert {items.length} {items.length === 1 ? 'image' : 'images'}
                    </button>
                  </>
                )}
                <p className="text-xs text-ink-3">
                  Everything happens on your device. Your originals aren't changed.
                </p>
              </>
            )}
          </div>
        </section>
      </aside>
    </div>
  )
}

function Row({
  item,
  result,
  names,
  selected,
  onSelect,
  onRemove,
  busy,
  stale,
}: {
  item: Item
  result?: Result
  names: { name: string; out: Output }[]
  selected: boolean
  onSelect: () => void
  onRemove: () => void
  busy: boolean
  stale: boolean
}) {
  const kind = inputKind(item.file.name, item.file.type)
  const first = names[0]?.out
  // Show the converted file once there is one, else the original if the browser can show it
  const thumbBlob = first ? first.blob : SHOWABLE.has(kind) ? item.file : null
  const total = names.reduce((s, n) => s + n.out.blob.size, 0)
  const change = total && item.file.size ? Math.round((total / item.file.size - 1) * 100) : 0

  return (
    <li
      className={`flex gap-3 px-4 py-2.5 ${selected ? 'bg-accent-soft shadow-[inset_3px_0_0_var(--accent)]' : ''}`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Preview ${item.file.name}`}
        className={`size-14 shrink-0 overflow-hidden rounded-lg border bg-sunken focus-visible:outline-2 focus-visible:outline-accent ${selected ? 'border-accent ring-1 ring-accent' : 'border-line'}`}
      >
        {thumbBlob ? (
          <Thumb blob={thumbBlob} />
        ) : (
          <span className="text-xs font-semibold text-ink-3">{kind.toUpperCase()}</span>
        )}
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <button
          type="button"
          onClick={onSelect}
          className="block w-full truncate text-left font-medium hover:underline focus-visible:outline-2 focus-visible:outline-accent"
          title={item.file.name}
        >
          {item.file.name}
        </button>
        {result && 'error' in result ? (
          <p className="mt-0.5 rounded-md bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
            {result.error}
          </p>
        ) : first ? (
          <div
            className={`text-xs text-ink-2 ${stale ? 'opacity-50' : ''}`}
            title={stale ? 'From the last convert, before the settings changed' : undefined}
          >
            {names.map((n) => (
              <p key={n.name} className="truncate" title={n.name}>
                {n.out.kept ? (
                  <>Kept original: the converted file was bigger</>
                ) : (
                  <>
                    {n.name} · {n.out.width} × {n.out.height}
                    {n.out.fits === false && ' · target size not reached'}
                    {n.out.quality !== undefined && ` · quality ${n.out.quality}`}
                  </>
                )}
              </p>
            ))}
            <p>
              {formatBytes(item.file.size)} → {formatBytes(total)}{' '}
              <span className={change <= 0 ? 'text-ok' : 'text-warn'}>
                ({change > 0 ? '+' : ''}
                {change}%)
              </span>
            </p>
          </div>
        ) : (
          <p className="text-xs text-ink-3">
            {kind === 'other' ? 'Image' : kind.toUpperCase()} · {formatBytes(item.file.size)}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-start gap-0.5">
        {first && !stale && (
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-md text-accent-text hover:bg-accent-soft"
            title="Download"
            onClick={() =>
              downloadFiles(
                names.map((n) => ({ name: n.name, blob: n.out.blob })),
                `${item.file.name.replace(/\.[^.]+$/, '')}-sizes.zip`,
              )
            }
            aria-label={`Download ${item.file.name} converted`}
          >
            <Download aria-hidden="true" className="size-4" />
          </button>
        )}
        <button
          type="button"
          className="inline-flex size-9 items-center justify-center rounded-md text-ink-3 hover:bg-danger-soft hover:text-danger disabled:opacity-50"
          onClick={onRemove}
          disabled={busy}
          title="Remove"
          aria-label={`Remove ${item.file.name}`}
        >
          <Trash2 aria-hidden="true" className="size-4" />
        </button>
      </div>
    </li>
  )
}
