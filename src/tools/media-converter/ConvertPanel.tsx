import {
  Download,
  ExternalLink,
  FileAudio,
  FileVideo,
  Image as ImageIcon,
  Play,
  RefreshCw,
  Square,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { PresetsPanel } from '../../components/PresetsPanel'
import { ProgressBar } from '../../components/ProgressBar'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import { RemoveButton } from '../../components/Controls'
import { downloadBlob } from '../../lib/download'
import { formatBytes, formatDuration } from '../../lib/format'
import { primaryButton, secondaryButton } from '../../lib/formStyles'
import { ensureIsolated, type Isolation } from '../../lib/isolation'
import { baseName } from '../../lib/pages'
import type { PresetStore } from '../../lib/presets'
import { engineFiles } from '../../lib/ffmpegEngine'
import { hasWebCodecs } from './lib/fastSupport'
import { CancelledError, convert, JobError } from './lib/job'
import { PlanError, type FastPlan, type Plan, type PlanContext } from './lib/plan'
import { readPreview, type Preview } from './lib/preview'
import type { MediaInfo } from './lib/probe'

export type Setter<O> = <K extends keyof O>(key: K, value: O[K]) => void

/** Everything that makes one mode (Convert video, Video to GIF…) different */
export interface ModeSpec<O extends object> {
  id: string
  accept: string
  /** Under the drop zone: which files work */
  hint: string
  /** What the thumbnails are read as */
  kind: 'video' | 'audio' | 'image'
  noun: [one: string, many: string]
  defaults: O
  presets: PresetStore<O>
  countAdvanced: (o: O) => number
  /** Settings that can't work, as a sentence, or null */
  check: (o: O) => string | null
  plan: (o: O, info: MediaInfo, ctx: PlanContext) => Plan
  /** The same job for the browser's own encoders (much faster), or null when it needs ffmpeg */
  fast?: (o: O, info: MediaInfo) => FastPlan | null
  /** The main button, e.g. "Convert to MP4" */
  action: (o: O, count: number) => string
  zipName: string
  settingsHelp: ReactNode
  listHelp: ReactNode
  basic: (o: O, set: Setter<O>) => ReactNode
  advanced: (o: O, set: Setter<O>) => ReactNode
  /** A warning for one file with these settings, like "long clip" */
  warn?: (o: O, preview: Preview) => string | null
}

interface Result {
  blob: Blob
  name: string
  url: string
  copied: boolean
  /** Made by the browser's own encoder rather than ffmpeg */
  fast: boolean
  /** Length of the source */
  duration: number
}

interface Item {
  id: number
  file: File
  /** undefined while reading */
  preview?: Preview
  state: 'waiting' | 'converting' | 'done' | 'error'
  error?: string
  result?: Result
}

type Step =
  | { step: 'idle' }
  | { step: 'download'; loaded: number; total: number }
  | { step: 'convert'; index: number; total: number; fraction: number; started: number }

/** Files are worked on in memory, so very big ones may not fit */
const BIG_FILE = 1024 ** 3

let nextId = 1

/** ffmpeg couldn't be downloaded */
class DownloadError extends Error {}

export function ConvertPanel<O extends object>({ spec }: { spec: ModeSpec<O> }) {
  const notify = useToast()
  const [isolation, setIsolation] = useState<Isolation | 'checking'>('checking')
  const [items, setItems] = useState<Item[]>([])
  const [options, setOptions] = useState<O>(spec.defaults)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [step, setStep] = useState<Step>({ step: 'idle' })
  const [made, setMade] = useState<{ options: O; ids: string } | null>(null)
  const [needDownload, setNeedDownload] = useState<number | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)

  const set: Setter<O> = useCallback(
    (key, value) => setOptions((o) => ({ ...o, [key]: value })),
    [],
  )

  // The faster multithreaded ffmpeg needs an isolated page; the first visit reloads once
  useEffect(() => {
    let live = true
    // Without isolation the single-threaded ffmpeg still works, so don't wait long for it
    const fallback = new Promise<Isolation>((r) => setTimeout(() => r('unsupported'), 5000))
    void Promise.race([ensureIsolated(), fallback]).then((s) => live && setIsolation(s))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (isolation === 'checking' || isolation === 'reloading') return
    void engineFiles()
      .bytesToDownload()
      .then(setNeedDownload)
      .catch(() => setNeedDownload(null))
  }, [isolation])

  // Stop ffmpeg when leaving the page
  useEffect(() => () => abort.current?.abort(), [])

  const patch = useCallback((id: number, change: Partial<Item>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)))
  }, [])

  function addFiles(files: File[]) {
    const fresh: Item[] = files.map((file) => ({ id: nextId++, file, state: 'waiting' }))
    setItems((prev) => [...prev, ...fresh])
    for (const it of fresh)
      void readPreview(it.file, spec.kind).then((preview) => patch(it.id, { preview }))
    const big = files.filter((f) => f.size > BIG_FILE)
    if (big.length)
      notify({
        kind: 'warning',
        id: `${spec.id}-big`,
        title: `${big.length === 1 ? big[0].name : `${big.length} files`} ${big.length === 1 ? 'is' : 'are'} over 1 GB`,
        detail:
          'Your browser may run out of memory converting it. If it fails, convert a shorter part with Start and End, or pick a smaller size.',
      })
  }

  function remove(id: number) {
    setItems((prev) => {
      const gone = prev.find((i) => i.id === id)
      if (gone?.result) URL.revokeObjectURL(gone.result.url)
      return prev.filter((i) => i.id !== id)
    })
  }

  function clear() {
    items.forEach((i) => i.result && URL.revokeObjectURL(i.result.url))
    setItems([])
    setMade(null)
    setOpen(null)
  }

  const busy = step.step !== 'idle'
  const ids = items.map((i) => i.id).join(',')
  const done = items.filter((i) => i.state === 'done' && i.result)
  const upToDate =
    made !== null && made.options === options && made.ids === ids && done.length === items.length

  async function run() {
    const problem = spec.check(options)
    if (problem) {
      setTab('advanced')
      notify({ kind: 'error', id: spec.id, title: 'Check the settings', detail: problem })
      return
    }
    const list = items
    if (!list.length) return
    const used = options
    const controller = new AbortController()
    abort.current = controller
    // ffmpeg is downloaded only when a file needs it: the browser's own encoders may do them all
    let ready: Promise<void> | null = null
    const prepare = () =>
      (ready ??= (async () => {
        const files = engineFiles()
        const left = await files.bytesToDownload().catch(() => 1)
        if (left <= 0) return
        const total = await files.downloadSize()
        setStep({ step: 'download', loaded: total - left, total })
        await files.download(
          (loaded, t) => setStep({ step: 'download', loaded, total: t }),
          controller.signal,
        )
        setNeedDownload(0)
      })().catch((e: unknown) => {
        throw new DownloadError(String(e))
      }))
    try {
      let failed = 0
      for (const [index, it] of list.entries()) {
        if (controller.signal.aborted) break
        const started = Date.now()
        setStep({ step: 'convert', index, total: list.length, fraction: 0, started })
        patch(it.id, { state: 'converting', error: undefined })
        try {
          const fastPlan = spec.fast
          const { blob, ext, copied, info, engine } = await convert(
            it.file,
            {
              plan: (info, ctx) => spec.plan(used, info, ctx),
              fast: fastPlan && ((info) => fastPlan(used, info)),
              prepare: async () => {
                await prepare()
                setStep({ step: 'convert', index, total: list.length, fraction: 0, started })
              },
            },
            (fraction) =>
              setStep({ step: 'convert', index, total: list.length, fraction, started }),
            controller.signal,
          )
          if (it.result) URL.revokeObjectURL(it.result.url)
          patch(it.id, {
            state: 'done',
            result: {
              blob,
              name: `${baseName(it.file.name)}.${ext}`,
              url: URL.createObjectURL(blob),
              copied,
              fast: engine === 'webcodecs',
              duration: info.duration,
            },
          })
        } catch (e) {
          // Without ffmpeg no other file can be converted either
          if (e instanceof DownloadError) throw e
          if (e instanceof CancelledError || controller.signal.aborted) {
            patch(it.id, { state: it.result ? 'done' : 'waiting' })
            break
          }
          failed++
          console.error(e)
          patch(it.id, {
            state: 'error',
            error:
              e instanceof JobError || e instanceof PlanError
                ? e.message
                : 'The converter stopped unexpectedly. Try again, or close other tabs to free memory.',
          })
        }
      }
      if (controller.signal.aborted)
        notify({ kind: 'info', id: spec.id, title: 'Stopped converting' })
      else {
        setMade({ options: used, ids: list.map((i) => i.id).join(',') })
        if (failed)
          notify({
            kind: failed === list.length ? 'error' : 'warning',
            id: spec.id,
            title:
              failed === list.length
                ? list.length === 1
                  ? "This file couldn't be converted"
                  : 'None of the files could be converted'
                : `${failed} of ${list.length} files couldn't be converted`,
            detail:
              list.length === 1
                ? 'The reason is shown under it.'
                : 'The reason is shown under each one.',
          })
      }
    } catch (e) {
      setItems((prev) =>
        prev.map((i) => (i.state === 'converting' ? { ...i, state: 'waiting' } : i)),
      )
      if (controller.signal.aborted) {
        notify({ kind: 'info', id: spec.id, title: 'Stopped converting' })
        return
      }
      console.error(e)
      const offline = !navigator.onLine
      notify({
        kind: 'error',
        id: spec.id,
        title:
          e instanceof DownloadError || offline
            ? "Couldn't download the converter"
            : "Couldn't start the converter",
        detail: offline
          ? "You're offline. Connect once to download it; after that it works offline."
          : 'Check your connection and try again. If it keeps failing, reload the page.',
      })
    } finally {
      abort.current = null
      setStep({ step: 'idle' })
    }
  }

  // ---- Rendering ----
  if (isolation === 'checking' || isolation === 'reloading')
    return (
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card">
        <ProgressBar label="Getting the converter ready…" />
      </div>
    )

  const picker = (
    <DropZone onFiles={addFiles} accept={spec.accept} hint={spec.hint} compact={items.length > 0} />
  )

  const downloadNote =
    needDownload && needDownload > 0
      ? spec.fast && hasWebCodecs()
        ? `Most videos convert in fast mode, with your browser's own encoder. Others need the full converter (${formatBytes(needDownload)}), downloaded once the first time.`
        : `The first conversion downloads the converter (${formatBytes(needDownload)}) once. After that it starts in a second, even offline.`
      : null

  if (items.length === 0)
    return (
      <div className="space-y-3">
        {picker}
        {downloadNote && <p className="text-sm text-ink-3">{downloadNote}</p>}
      </div>
    )

  const progress =
    step.step === 'download' ? (
      <ProgressBar
        label={`Downloading the converter… ${formatBytes(step.loaded)} of ${formatBytes(step.total)}`}
        value={(step.loaded / Math.max(1, step.total)) * 100}
      />
    ) : step.step === 'convert' ? (
      <ProgressBar
        label={convertLabel(step)}
        value={((step.index + step.fraction) / step.total) * 100}
      />
    ) : null

  const Icon = spec.kind === 'audio' ? FileAudio : spec.kind === 'image' ? ImageIcon : FileVideo

  return (
    <Workspace
      main={
        <>
          {picker}
          <SettingsArea
            idPrefix={spec.id}
            tab={tab}
            onTab={setTab}
            advancedCount={spec.countAdvanced(options)}
            help={spec.settingsHelp}
            onReset={() => {
              setOptions({ ...spec.defaults })
              notify({
                kind: 'info',
                id: `${spec.id}-reset`,
                title: 'Settings are back to the defaults',
              })
            }}
          >
            {tab === 'basic' ? (
              spec.basic(options, set)
            ) : (
              <>
                {spec.advanced(options, set)}
                <PresetsPanel
                  store={spec.presets}
                  options={options}
                  onLoad={setOptions}
                  description="Save these settings to use again."
                />
              </>
            )}
          </SettingsArea>
        </>
      }
      side={
        <SidePanel
          id={`${spec.id}-files`}
          title={`${items.length} ${items.length === 1 ? spec.noun[0] : spec.noun[1]}`}
          help={spec.listHelp}
          onClear={clear}
          busy={busy}
          footer={
            progress ? (
              <>
                {progress}
                <button
                  type="button"
                  className={`${secondaryButton} w-full`}
                  onClick={() => abort.current?.abort()}
                >
                  <Square aria-hidden="true" className="size-4" />
                  Stop converting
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
                      zipName={spec.zipName}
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
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {spec.action(options, items.length)}
                  </button>
                )}
                {downloadNote && <p className="text-xs text-ink-3">{downloadNote}</p>}
              </>
            )
          }
        >
          <ul className="divide-y divide-line">
            {items.map((it) => (
              <FileRow
                key={it.id}
                item={it}
                icon={Icon}
                warning={it.preview && spec.warn ? spec.warn(options, it.preview) : null}
                busy={busy}
                open={open === it.id}
                onToggle={() => setOpen((o) => (o === it.id ? null : it.id))}
                onRemove={() => remove(it.id)}
              />
            ))}
          </ul>
        </SidePanel>
      }
    />
  )
}

function convertLabel(step: Extract<Step, { step: 'convert' }>): string {
  const which = step.total > 1 ? `file ${step.index + 1} of ${step.total}` : ''
  const elapsed = (Date.now() - step.started) / 1000
  const left =
    step.fraction > 0.03 && elapsed > 3 ? (elapsed * (1 - step.fraction)) / step.fraction : null
  const eta =
    left === null
      ? ''
      : left < 60
        ? ', under a minute left'
        : `, about ${formatDuration(left)} left`
  if (!which) return `Converting${eta || '…'}`
  return `Converting ${which}${eta}`
}

function FileRow({
  item,
  icon: Icon,
  warning,
  busy,
  open,
  onToggle,
  onRemove,
}: {
  item: Item
  icon: typeof FileVideo
  warning: string | null
  busy: boolean
  open: boolean
  onToggle: () => void
  onRemove: () => void
}) {
  const { file, preview, result } = item
  const details = [
    preview?.duration ? formatDuration(preview.duration) : null,
    preview?.width && preview?.height ? `${preview.width}×${preview.height}` : null,
    formatBytes(file.size),
  ].filter(Boolean)
  const kind = result?.blob.type.split('/')[0]
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        {preview?.thumb ? (
          <img
            src={preview.thumb}
            alt=""
            className="size-14 shrink-0 rounded-lg border border-line bg-sunken object-cover"
          />
        ) : (
          <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-lg border border-line bg-sunken text-ink-3">
            <Icon aria-hidden="true" className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1 text-sm">
          <p className="truncate font-medium" title={file.name}>
            {file.name}
          </p>
          <p className="text-xs text-ink-2">{details.join(' · ')}</p>
          {item.state === 'converting' && (
            <p className="text-xs text-ink-3" role="status">
              Converting…
            </p>
          )}
          {item.state === 'done' && result && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="text-ink-2">
                <span className="font-medium text-ink">
                  {result.name.split('.').pop()?.toUpperCase()}
                </span>{' '}
                · {formatBytes(result.blob.size)}
                {result.copied ? ' · copied, not re-encoded' : ''}
                {result.fast && !result.copied ? ' · fast mode' : ''}
              </span>
              <button
                type="button"
                onClick={onToggle}
                aria-expanded={open}
                className="inline-flex items-center gap-1 font-medium text-accent-text underline-offset-2 hover:underline"
              >
                {open ? (
                  <X aria-hidden="true" className="size-3" />
                ) : (
                  <Play aria-hidden="true" className="size-3" />
                )}
                {open ? 'Hide preview' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(result.blob, result.name)}
                className="inline-flex items-center gap-1 font-medium text-accent-text underline-offset-2 hover:underline"
              >
                <Download aria-hidden="true" className="size-3" />
                Download
              </button>
            </div>
          )}
          {item.state === 'error' && (
            <p className="mt-1 rounded-md bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
              {item.error}
            </p>
          )}
          {warning && item.state !== 'error' && (
            <p className="mt-1 flex gap-1.5 rounded-md bg-warn-soft px-2 py-1 text-xs text-ink">
              <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0 text-warn" />
              {warning}
            </p>
          )}
        </div>
        <RemoveButton name={file.name} onClick={onRemove} disabled={busy} />
      </div>
      {open && result && (
        <div className="mt-3 space-y-1.5">
          {kind === 'video' ? (
            <video
              src={result.url}
              controls
              playsInline
              className="max-h-64 w-full rounded-lg border border-line bg-black"
            />
          ) : kind === 'audio' ? (
            <audio src={result.url} controls className="w-full" />
          ) : (
            <img
              src={result.url}
              alt={`Preview of ${result.name}`}
              className="max-h-64 w-full rounded-lg border border-line bg-sunken object-contain"
            />
          )}
          <a
            href={result.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-accent-text underline-offset-2 hover:underline"
          >
            Open in a new tab
            <ExternalLink aria-hidden="true" className="size-3" />
          </a>
        </div>
      )}
    </li>
  )
}
