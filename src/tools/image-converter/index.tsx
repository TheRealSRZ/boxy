import { useEffect, useMemo, useRef, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { ProgressBar } from '../../components/ProgressBar'
import { SettingsTabs, type SettingsTab } from '../../components/SettingsTabs'
import { dedupeNames, downloadFiles } from '../../lib/download'
import { formatBytes } from '../../lib/format'
import { smallButton } from '../../lib/formStyles'
import { AdvancedOptions } from './AdvancedOptions'
import { decodeImage } from './decode'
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

const button =
  'inline-flex items-center justify-center rounded-md px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${button} bg-blue-600 text-white hover:bg-blue-700`
const secondary = `${button} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800`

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
      />
    </section>
  )

  if (items.length === 0) return picker

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-8">
        {picker}
        <section aria-labelledby="image-settings-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="image-settings-heading" className="font-semibold">
              Settings
            </h2>
            <button
              type="button"
              onClick={() => setOptions(DEFAULT_IMAGE_OPTIONS)}
              className="text-sm text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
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
            className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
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
      <aside className="lg:sticky lg:top-6">
        <section
          aria-labelledby="images-heading"
          className="flex max-h-[44rem] flex-col rounded-lg border border-zinc-200 bg-white lg:max-h-[calc(100dvh-10rem)] dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="space-y-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="images-heading" className="font-semibold">
                {items.length} {items.length === 1 ? 'image' : 'images'}
              </h2>
              <button
                type="button"
                onClick={clear}
                disabled={progress !== null}
                className="text-sm text-zinc-600 underline hover:text-zinc-900 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                Clear all
              </button>
            </div>
            {selectedItem && support && (
              <LivePreview file={selectedItem.file} options={options} support={support} />
            )}
          </div>

          <ol className="min-h-24 flex-1 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800">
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

          <div className="space-y-3 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
            {progress ? (
              <>
                <ProgressBar
                  label={`Converting ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`}
                  value={(progress.done / progress.total) * 100}
                />
                <button
                  type="button"
                  className={secondary}
                  onClick={() => (cancelled.current = true)}
                >
                  Stop
                </button>
              </>
            ) : (
              <>
                {upToDate && outputs.length > 0 ? (
                  <>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400" role="status">
                      {formatBytes(inBytes)} → {formatBytes(outBytes)}
                      {failed > 0 && (
                        <span className="text-red-700 dark:text-red-400">
                          {' '}
                          · {failed} couldn't be converted
                        </span>
                      )}
                    </p>
                    <DownloadButton
                      files={outputs.map((o) => ({ name: o.name, blob: o.out.blob }))}
                      zipName="converted-images.zip"
                    />
                    <button type="button" className={`${smallButton} block`} onClick={run}>
                      Convert again
                    </button>
                  </>
                ) : (
                  <>
                    {(stale || (convertedWith !== null && missing > 0)) && (
                      <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
                        {stale
                          ? 'Settings changed since the last convert.'
                          : `${missing} new ${missing === 1 ? 'image' : 'images'} added.`}{' '}
                        Convert again to update the files.
                      </p>
                    )}
                    <button type="button" className={primary} onClick={run} disabled={!support}>
                      Convert {items.length} {items.length === 1 ? 'image' : 'images'}
                    </button>
                  </>
                )}
                <p className="text-xs text-zinc-500">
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
    <li className={`flex gap-3 px-4 py-2 ${selected ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Preview ${item.file.name}`}
        className="size-12 shrink-0 overflow-hidden rounded border border-zinc-200 bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-zinc-700 dark:bg-zinc-800"
      >
        {thumbBlob ? (
          <Thumb blob={thumbBlob} />
        ) : (
          <span className="text-[10px] font-semibold text-zinc-500">{kind.toUpperCase()}</span>
        )}
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <button
          type="button"
          onClick={onSelect}
          className="block w-full truncate text-left font-medium hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
          title={item.file.name}
        >
          {item.file.name}
        </button>
        {result && 'error' in result ? (
          <p className="text-xs text-red-700 dark:text-red-400">{result.error}</p>
        ) : first ? (
          <div
            className={`text-xs text-zinc-600 dark:text-zinc-400 ${stale ? 'opacity-50' : ''}`}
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
              <span
                className={
                  change <= 0
                    ? 'text-green-700 dark:text-green-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                ({change > 0 ? '+' : ''}
                {change}%)
              </span>
            </p>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            {kind === 'other' ? 'Image' : kind.toUpperCase()} · {formatBytes(item.file.size)}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {first && !stale && (
          <button
            type="button"
            className="text-xs font-medium text-blue-700 underline dark:text-blue-400"
            onClick={() =>
              downloadFiles(
                names.map((n) => ({ name: n.name, blob: n.out.blob })),
                `${item.file.name.replace(/\.[^.]+$/, '')}-sizes.zip`,
              )
            }
            aria-label={`Download ${item.file.name} converted`}
          >
            Download
          </button>
        )}
        <button
          type="button"
          className="text-xs text-zinc-500 underline hover:text-zinc-900 disabled:opacity-50 dark:hover:text-zinc-100"
          onClick={onRemove}
          disabled={busy}
          aria-label={`Remove ${item.file.name}`}
        >
          Remove
        </button>
      </div>
    </li>
  )
}
