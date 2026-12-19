import { Mic, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useToast } from '../../../components/toastContext'
import { primaryButton, secondaryButton } from '../../../lib/formStyles'
import { AudioEditError, type Clip } from '../lib/clip'
import { startRecording, type Recording } from '../lib/record'
import { formatTime } from '../lib/timecode'

/**
 * Recording from the microphone: asks for it, shows the time and a level
 * meter, then hands over the sound. Starts as soon as it's shown.
 */
export function RecordPanel({
  title,
  useLabel,
  onDone,
  onCancel,
}: {
  title: string
  /** The finish button, e.g. "Stop and edit" */
  useLabel: string
  onDone: (clip: Clip) => void
  onCancel: () => void
}) {
  const notify = useToast()
  const [phase, setPhase] = useState<'asking' | 'recording' | 'finishing'>('asking')
  const rec = useRef<Recording | null>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  const meterRef = useRef<HTMLDivElement>(null)
  const stopRef = useRef<HTMLButtonElement>(null)
  // Callbacks change with every render of the parent; the effect below runs once
  const latest = useRef({ onDone, onCancel })
  useEffect(() => {
    latest.current = { onDone, onCancel }
  })

  useEffect(() => {
    let live = true
    let frame = 0
    startRecording()
      .then((r) => {
        if (!live) return r.cancel()
        rec.current = r
        setPhase('recording')
        const tick = () => {
          if (timeRef.current) timeRef.current.textContent = formatTime(r.elapsed(), 1)
          if (meterRef.current)
            meterRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, r.level()))})`
          frame = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch((e: unknown) => {
        if (!live) return
        if (!(e instanceof AudioEditError)) console.error(e)
        notify({
          kind: 'error',
          id: 'record',
          title: "Couldn't start recording",
          detail:
            e instanceof AudioEditError
              ? e.message
              : 'Check that a microphone is connected and that this site may use it, then try again.',
        })
        latest.current.onCancel()
      })
    return () => {
      live = false
      cancelAnimationFrame(frame)
      rec.current?.cancel()
      rec.current = null
    }
  }, [notify])

  useEffect(() => {
    if (phase === 'recording') stopRef.current?.focus()
  }, [phase])

  async function finish() {
    const r = rec.current
    if (!r) return
    rec.current = null
    setPhase('finishing')
    try {
      const clip = await r.stop()
      latest.current.onDone(clip)
    } catch (e) {
      if (!(e instanceof AudioEditError)) console.error(e)
      notify({
        kind: 'error',
        id: 'record',
        title: "Couldn't keep the recording",
        detail:
          e instanceof AudioEditError
            ? e.message
            : 'Something unexpected went wrong. Record again, or reload the page if it keeps happening.',
      })
      latest.current.onCancel()
    }
  }

  return (
    <section
      aria-label={title}
      className="rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <div className="flex items-center gap-3">
        <span
          className={`inline-flex size-10 shrink-0 items-center justify-center rounded-full ${phase === 'recording' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-text'}`}
        >
          <Mic aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-ink-2" role="status">
            {phase === 'asking'
              ? 'Allow the microphone when your browser asks.'
              : phase === 'finishing'
                ? 'Getting the recording ready…'
                : 'Recording. Speak or play now.'}
          </p>
        </div>
        <span
          ref={timeRef}
          className="font-mono text-lg tabular-nums"
          aria-label="Time recorded"
          hidden={phase === 'asking'}
        >
          0:00.0
        </span>
      </div>
      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-sunken ring-1 ring-line ring-inset"
        aria-hidden="true"
      >
        <div
          ref={meterRef}
          className="h-full origin-left rounded-full bg-accent"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          ref={stopRef}
          type="button"
          className={primaryButton}
          disabled={phase !== 'recording'}
          onClick={() => void finish()}
        >
          <Square aria-hidden="true" className="size-4" />
          {useLabel}
        </button>
        <button
          type="button"
          className={secondaryButton}
          disabled={phase === 'finishing'}
          onClick={onCancel}
        >
          <X aria-hidden="true" className="size-4" />
          Discard recording
        </button>
      </div>
    </section>
  )
}
