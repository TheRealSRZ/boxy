import { Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DropZone } from '../../components/DropZone'
import { ProgressBar } from '../../components/ProgressBar'
import { useToast } from '../../components/toastContext'
import { secondaryButton } from '../../lib/formStyles'
import { ensureIsolated, type Isolation } from '../../lib/isolation'
import { AUDIO_ACCEPT, AUDIO_HINT } from './accept'
import type { EditorDoc } from './editorState'
import { AudioEditError, type Clip } from './lib/clip'
import { EMPTY_TAGS, openAudio, type OpenProgress } from './lib/decode'
import { canRecord } from './lib/record'
import { Editor } from './panels/Editor'
import { RecordPanel } from './panels/RecordPanel'

/** Files are decoded into memory as 32-bit samples, so very big ones may not fit */
const BIG_FILE = 1024 ** 3

let nextId = 1

function recordingName(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `Recording ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`
}

function micAvailable(): boolean {
  try {
    return canRecord()
  } catch {
    return false
  }
}

/** The audio clip editor page: open or record a sound, then edit and export it */
export default function AudioEditor() {
  const notify = useToast()
  const [isolation, setIsolation] = useState<Isolation | 'checking'>('checking')
  const [doc, setDoc] = useState<EditorDoc | null>(null)
  const [opening, setOpening] = useState<{ name: string; progress: OpenProgress } | null>(null)
  const [recording, setRecording] = useState(false)
  const [clipboard, setClipboard] = useState<Clip | null>(null)
  const [mic] = useState(micAvailable)
  const abort = useRef<AbortController | null>(null)

  // ffmpeg (for odd formats and most exports) runs faster on an isolated page.
  // The first visit may reload once for it, so this happens before any file is opened.
  useEffect(() => {
    let live = true
    const fallback = new Promise<Isolation>((r) => setTimeout(() => r('unsupported'), 5000))
    void Promise.race([ensureIsolated(), fallback]).then((s) => live && setIsolation(s))
    return () => {
      live = false
      abort.current?.abort()
    }
  }, [])

  async function open(file: File) {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    if (file.size > BIG_FILE)
      notify({
        kind: 'warning',
        id: 'ae-big',
        title: `${file.name} is over 1 GB`,
        detail:
          'Your browser may run out of memory opening it. If it fails, cut it into shorter parts with the Audio/video converter first.',
      })
    setOpening({ name: file.name, progress: { step: 'decode', fraction: null } })
    try {
      const opened = await openAudio(
        file,
        (progress) => !controller.signal.aborted && setOpening({ name: file.name, progress }),
        controller.signal,
      )
      if (controller.signal.aborted) return
      setDoc({
        id: nextId++,
        name: file.name,
        format: opened.format,
        tags: opened.tags,
        cover: opened.cover,
        clip: opened.clip,
      })
    } catch (e) {
      if (controller.signal.aborted) {
        notify({ kind: 'info', id: 'ae-open', title: `Stopped opening ${file.name}` })
        return
      }
      if (!(e instanceof AudioEditError)) console.error(e)
      notify({
        kind: 'error',
        id: 'ae-open',
        title: `Couldn't open ${file.name}`,
        detail:
          e instanceof AudioEditError
            ? e.message
            : !navigator.onLine
              ? "This format needs the converter, which couldn't be downloaded offline. Connect once and try again, or open an MP3 or WAV file."
              : 'Something unexpected went wrong. Try again, or convert it to WAV with the Audio/video converter first.',
      })
    } finally {
      if (abort.current === controller) {
        abort.current = null
        setOpening(null)
      }
    }
  }

  function editRecording(clip: Clip) {
    setRecording(false)
    setDoc({
      id: nextId++,
      name: recordingName(),
      format: 'Recording',
      tags: { ...EMPTY_TAGS },
      cover: null,
      clip,
    })
  }

  if (isolation === 'checking' || isolation === 'reloading')
    return (
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card">
        <ProgressBar label="Getting the editor ready…" />
      </div>
    )

  const openingCard = opening && (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="min-w-0 flex-1 basis-60" aria-live="polite">
        <ProgressBar
          label={
            opening.progress.step === 'download'
              ? 'Downloading the converter for this format (one time)…'
              : `Opening ${opening.name}…`
          }
          value={opening.progress.fraction === null ? undefined : opening.progress.fraction * 100}
        />
      </div>
      <button type="button" className={secondaryButton} onClick={() => abort.current?.abort()}>
        <Square aria-hidden="true" className="size-4" />
        Cancel
      </button>
    </div>
  )

  if (doc)
    return (
      <div className="space-y-4">
        {openingCard}
        <Editor
          key={doc.id}
          doc={doc}
          clipboard={clipboard}
          setClipboard={setClipboard}
          onOpenFile={(f) => void open(f)}
          onClose={() => setDoc(null)}
          opening={Boolean(opening)}
        />
      </div>
    )

  if (recording)
    return (
      <RecordPanel
        title="Recording a new clip"
        useLabel="Stop and edit"
        onDone={editRecording}
        onCancel={() => setRecording(false)}
      />
    )

  return (
    <section aria-labelledby="ae-empty-heading" className="space-y-4">
      <div>
        <h2 id="ae-empty-heading" className="text-lg font-semibold">
          Open a sound to edit
        </h2>
        <p className="text-sm text-ink-2">
          See it as a waveform, cut and fade it, clean it up, then save it as MP3, WAV and more.
        </p>
      </div>
      {openingCard ?? (
        <DropZone
          onFiles={(f) => void open(f[0])}
          accept={AUDIO_ACCEPT}
          hint={AUDIO_HINT}
          multiple={false}
        />
      )}
      {mic && !opening && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-ink-3">or</span>
          <button type="button" className={secondaryButton} onClick={() => setRecording(true)}>
            <Mic aria-hidden="true" className="size-4" />
            Record with microphone
          </button>
        </div>
      )}
    </section>
  )
}
