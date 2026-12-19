import { Download, FileAudio, RefreshCw, Square, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Choices, FileNameField } from '../../../components/Controls'
import { DownloadButton } from '../../../components/DownloadButton'
import { ProgressBar } from '../../../components/ProgressBar'
import { useToast } from '../../../components/toastContext'
import { SidePanel, StaleNote } from '../../../components/ToolLayout'
import { downloadBlob } from '../../../lib/download'
import { formatBytes, formatDuration } from '../../../lib/format'
import { primaryButton, secondaryButton } from '../../../lib/formStyles'
import { baseName } from '../../../lib/pages'
import { markerParts, type EditorDoc } from '../editorState'
import { AudioEditError, clipLength, sliceClip, type Clip, type Span } from '../lib/clip'
import type { Tags } from '../lib/decode'
import {
  checkExport,
  EXPORT_TYPES,
  exportName,
  exportWarning,
  type ExportFormat,
  type ExportOptions,
} from '../lib/exportPlan'
import { CancelledError, encoderDownloadSize, exportClip } from '../lib/exporter'
import type { EditorApi } from '../useEditor'
import { SelectField } from './common'
import { NEED_SELECTION } from './text'
import { ActionButton } from './Tip'
import type { Setter } from './types'

const SHORT_NAME: Record<ExportFormat, string> = {
  mp3: 'MP3',
  m4a: 'M4A',
  wav: 'WAV',
  flac: 'FLAC',
  ogg: 'OGG',
  opus: 'Opus',
  m4r: 'ringtone',
}

interface Result {
  name: string
  blob: Blob
}

type Step =
  | { step: 'idle' }
  | { step: 'download'; fraction: number | null }
  | { step: 'encode'; index: number; total: number; fraction: number | null }

/** The parts to export for these settings, or a reason there are none */
function exportParts(
  what: ExportOptions['what'],
  clip: Clip,
  selection: Span | null,
  markers: EditorApi['state']['markers'],
): { parts: (Span | null)[]; reason: string | null } {
  if (what === 'selection')
    return selection ? { parts: [selection], reason: null } : { parts: [], reason: NEED_SELECTION }
  if (what === 'markers') {
    // Parts shorter than 10 ms come from markers on top of each other
    const parts = markerParts(clipLength(clip), markers, Math.round(clip.sampleRate / 100))
    return parts.length > 1
      ? { parts, reason: null }
      : { parts: [], reason: 'Add a marker first: each marker starts a new part.' }
  }
  return { parts: [null], reason: null }
}

/** The side panel: what to save, as what, and the files made */
export function ExportPanel({
  editor,
  doc,
  options: o,
  setOption: set,
  tags,
  onProblem,
}: {
  editor: EditorApi
  doc: EditorDoc
  options: ExportOptions
  setOption: Setter<ExportOptions>
  tags: Tags
  /** A setting needs fixing on the Advanced tab */
  onProblem: () => void
}) {
  const notify = useToast()
  const { clip, selection, markers } = editor.state
  const [step, setStep] = useState<Step>({ step: 'idle' })
  const [results, setResults] = useState<Result[]>([])
  const [made, setMade] = useState<{ clip: Clip; key: string } | null>(null)
  const [needDownload, setNeedDownload] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)

  // Stop exporting when the editor closes
  useEffect(() => () => abort.current?.abort(), [])

  // How much the encoder still needs; asked again after each edit, since effects
  // like speed and noise reduction download the same engine
  const idle = editor.busy === null
  useEffect(() => {
    if (!idle) return
    let live = true
    encoderDownloadSize()
      .then((n) => live && setNeedDownload(n))
      .catch(() => live && setNeedDownload(null))
    return () => {
      live = false
    }
  }, [idle])

  const type = EXPORT_TYPES[o.format]
  const lossless = o.format === 'wav' || o.format === 'flac'
  const { parts, reason } = exportParts(o.what, clip, selection, markers)
  const exportedSeconds =
    parts.reduce((sum, s) => sum + (s ? s.end - s.start : clipLength(clip)), 0) / clip.sampleRate
  const source = {
    sampleRate: clip.sampleRate,
    channels: clip.channels.length,
    duration: exportedSeconds,
    hasCover: Boolean(doc.cover),
  }
  const warning = exportWarning(o, source)
  // What this export would be made from, to tell when the files are out of date
  const key = JSON.stringify([o, tags, parts])
  const upToDate = made !== null && made.clip === clip && made.key === key && results.length > 0
  const original = baseName(doc.name)
  const count = parts.length

  const action =
    o.what === 'markers' && count > 1
      ? `Export ${count} parts as ${SHORT_NAME[o.format]}`
      : o.what === 'selection'
        ? `Export selection as ${SHORT_NAME[o.format]}`
        : `Export as ${SHORT_NAME[o.format]}`

  async function run() {
    const problem = checkExport(o)
    if (problem) {
      onProblem()
      notify({
        kind: 'error',
        id: 'ae-export',
        title: 'Check the export settings',
        detail: problem,
      })
      return
    }
    if (reason) return
    const controller = new AbortController()
    abort.current = controller
    const used = { clip, key, parts, options: o, tags }
    const out: Result[] = []
    try {
      for (const [index, span] of used.parts.entries()) {
        setStep({ step: 'encode', index, total: used.parts.length, fraction: 0 })
        const piece = span ? sliceClip(used.clip, span) : used.clip
        const blob = await exportClip(
          piece,
          used.options,
          used.tags,
          doc.cover,
          (p) =>
            setStep(
              p.step === 'download'
                ? { step: 'download', fraction: p.fraction }
                : { step: 'encode', index, total: used.parts.length, fraction: p.fraction },
            ),
          controller.signal,
        )
        const part = used.parts.length > 1 ? index + 1 : null
        out.push({ name: `${exportName(used.options.fileName, original, part)}.${type.ext}`, blob })
      }
      setResults(out)
      setMade({ clip: used.clip, key: used.key })
      setNeedDownload(0)
      editor.markSaved(used.clip)
      notify({
        kind: 'success',
        id: 'ae-export',
        title: out.length > 1 ? `Made ${out.length} files` : `Made ${out[0].name}`,
        detail: 'Download from the Export panel.',
      })
    } catch (e) {
      if (controller.signal.aborted || e instanceof CancelledError) {
        notify({ kind: 'info', id: 'ae-export', title: 'Stopped exporting' })
        return
      }
      console.error(e)
      const offline = !navigator.onLine
      notify({
        kind: 'error',
        id: 'ae-export',
        title: "Couldn't export",
        detail:
          e instanceof AudioEditError
            ? e.message
            : offline
              ? "The encoder couldn't be downloaded because you're offline. Connect once, or export as WAV, which works offline."
              : 'Something unexpected went wrong. Try again, try WAV, or close other tabs to free memory.',
      })
    } finally {
      abort.current = null
      setStep({ step: 'idle' })
    }
  }

  const progress =
    step.step === 'download' ? (
      <ProgressBar
        label="Downloading the encoder (one time)…"
        value={step.fraction === null ? undefined : step.fraction * 100}
      />
    ) : step.step === 'encode' ? (
      <ProgressBar
        label={step.total > 1 ? `Exporting part ${step.index + 1} of ${step.total}…` : 'Exporting…'}
        value={
          step.fraction === null
            ? undefined
            : ((step.index + step.fraction) / Math.max(1, step.total)) * 100
        }
      />
    ) : null

  const downloadNote =
    needDownload && needDownload > 0 && o.format !== 'wav'
      ? `The first ${SHORT_NAME[o.format]} export downloads the encoder (${formatBytes(needDownload)}) once. After that it works offline. WAV needs no download.`
      : null

  const what =
    o.what === 'selection' ? 'The selection' : o.what === 'markers' ? 'Marker parts' : 'Whole clip'

  return (
    <SidePanel
      id="ae-export"
      title="Export"
      help="Makes a new file from the edited sound. Your original file isn't changed. Format and quality are here; sample rate, bitrate, song tags and presets are on the Advanced tab."
      top={
        <p className="text-sm text-ink-2">
          <span className="font-medium text-ink">{what}</span>
          {exportedSeconds > 0 && ` · ${formatDuration(exportedSeconds)}`}
          {count > 1 && ` · ${count} files`} · {type.label}
          {!lossless && !o.customBitrate && ` · ${o.quality === 'small' ? 'smallest' : o.quality}`}
          {!lossless && o.customBitrate && ` · ${o.bitrate} kbps`}
        </p>
      }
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
              Stop exporting
            </button>
          </>
        ) : (
          <>
            {made && !upToDate && results.length > 0 && (
              <StaleNote>
                The sound or settings changed. Export again to update the files.
              </StaleNote>
            )}
            {upToDate ? (
              <>
                <DownloadButton files={results} zipName={`${original}.zip`} />
                <button
                  type="button"
                  className={`${secondaryButton} w-full`}
                  onClick={() => void run()}
                >
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Export again
                </button>
              </>
            ) : (
              <ActionButton
                icon={FileAudio}
                label={action}
                disabledReason={reason}
                onClick={() => void run()}
                className={`${primaryButton} w-full`}
              />
            )}
            {downloadNote && <p className="text-xs text-ink-3">{downloadNote}</p>}
          </>
        )
      }
    >
      <div className="space-y-4 px-4 py-4">
        <Choices
          label="What to export"
          name="ae-export-what"
          value={o.what}
          onChange={(v) => set('what', v)}
          columns="grid-cols-1"
          choices={[
            {
              id: 'all',
              label: 'Whole clip',
              note: formatDuration(clipLength(clip) / clip.sampleRate),
            },
            {
              id: 'selection',
              label: 'Selection',
              note: selection
                ? formatDuration((selection.end - selection.start) / clip.sampleRate)
                : 'Nothing selected yet',
            },
            {
              id: 'markers',
              label: 'One file per part',
              note: markers.length
                ? `${markerParts(clipLength(clip), markers, Math.round(clip.sampleRate / 100)).length} parts between markers, as a ZIP`
                : 'Add markers to split the clip',
            },
          ]}
        />
        <SelectField
          label="Format"
          value={o.format}
          onChange={(v) => set('format', v)}
          choices={(Object.keys(EXPORT_TYPES) as ExportFormat[]).map((f) => ({
            id: f,
            label: EXPORT_TYPES[f].label,
          }))}
          help="MP3 plays everywhere. M4A (AAC) suits Apple devices. WAV and FLAC lose nothing; FLAC is about half the size. Opus is best at small sizes. The ringtone format is for iPhones (up to 40 seconds)."
        />
        {lossless ? (
          <p className="text-sm text-ink-3">
            {type.label} keeps every detail, so there's no quality to pick.
          </p>
        ) : o.customBitrate ? (
          <p className="text-sm text-ink-3">Bitrate: {o.bitrate} kbps, set on the Advanced tab.</p>
        ) : (
          <Choices
            label="Sound quality"
            name="ae-export-quality"
            value={o.quality}
            onChange={(v) => set('quality', v)}
            columns="grid-cols-3"
            help="Higher quality makes bigger files. Balanced is hard to tell from the original for most listening."
            choices={[
              { id: 'high', label: 'High' },
              { id: 'balanced', label: 'Balanced' },
              { id: 'small', label: 'Smallest' },
            ]}
          />
        )}
        <FileNameField
          label={count > 1 ? 'File names' : 'File name'}
          value={o.fileName}
          onChange={(v) => set('fileName', v)}
          ext={`.${type.ext}`}
          hint={
            count > 1
              ? '{name} is the original name, {n} the part number.'
              : '{name} is the original file name.'
          }
        />
        {warning && (
          <p className="flex gap-1.5 rounded-md bg-warn-soft px-2 py-1.5 text-xs text-ink">
            <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0 text-warn" />
            {warning}
          </p>
        )}
        {results.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-sm font-medium">{upToDate ? 'Ready' : 'Last export'}</h3>
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
              {results.map((r) => (
                <li key={r.name} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium" title={r.name}>
                      {r.name}
                    </span>
                    <span className="text-xs text-ink-3">{formatBytes(r.blob.size)}</span>
                  </span>
                  <button
                    type="button"
                    className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent-text hover:bg-hover"
                    onClick={() => downloadBlob(r.blob, r.name)}
                    aria-label={`Download ${r.name}`}
                  >
                    <Download aria-hidden="true" className="size-3.5" />
                    Download
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SidePanel>
  )
}
