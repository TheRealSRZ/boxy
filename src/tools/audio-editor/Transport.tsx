import {
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Square,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Field } from '../../components/Form'
import { useToast } from '../../components/toastContext'
import { inputClass, primaryButton } from '../../lib/formStyles'
import type { Span } from './lib/clip'
import { formatTime, parseTime } from './lib/timecode'
import { iconButton, iconButtonOn } from './waveform/styles'

export interface TransportProps {
  playing: boolean
  loop: boolean
  sampleRate: number
  /** Clip length in samples */
  length: number
  cursor: number
  selection: Span | null
  /** Playback position while playing, else null; read every animation frame */
  getPlayhead: () => number | null
  onPlayPause: () => void
  /** Stop and go back to the cursor */
  onStop: () => void
  onToggleLoop: () => void
  onJump: (to: 'start' | 'end') => void
  /** From the typed Start / End / Length boxes */
  onSelection: (s: Span | null) => void
  onCursor: (at: number) => void
  /** 0..1, playback only (not the exported file) */
  volume: number
  onVolume: (v: number) => void
}

const HOW_TO_TYPE = 'Type a time like 1:30.5, 90 or 1m30s.'

/** Play/pause, stop, loop, jump, the time display and typed selection times */
export function Transport(props: TransportProps) {
  const { playing, loop, sampleRate: sr, length, cursor, selection } = props
  const notify = useToast()
  const empty = length <= 0
  const fmt = (samples: number) => formatTime(samples / sr)

  // The position, written straight into the page every frame while playing (no re-render)
  const posRef = useRef<HTMLSpanElement>(null)
  const getPlayhead = useRef(props.getPlayhead)
  useLayoutEffect(() => {
    getPlayhead.current = props.getPlayhead
  })
  useLayoutEffect(() => {
    const el = posRef.current
    if (!el) return
    const show = (at: number) => {
      el.textContent = formatTime(at / sr, 2)
    }
    show(cursor)
    if (!playing) return
    let raf = 0
    const tick = () => {
      show(getPlayhead.current() ?? cursor)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, cursor, sr])

  /** A typed time in samples, or null after saying how to fix it */
  const read = (text: string, what: string): number | null => {
    const t = parseTime(text)
    if (t === null) {
      notify({
        kind: 'error',
        id: 'audio-transport-time',
        title: `The ${what} time couldn't be read`,
        detail: HOW_TO_TYPE,
      })
      return null
    }
    return Math.round(t * sr)
  }
  /** A time kept inside the clip, saying so when it was past the end */
  const keepInClip = (at: number, what: string) => {
    if (at <= length) return at
    notify({
      kind: 'warning',
      id: 'audio-transport-time',
      title: `${what} moved to the end of the clip`,
      detail: `The clip is ${fmt(length)} long.`,
    })
    return length
  }
  const refuse = (title: string, detail: string) => {
    notify({ kind: 'error', id: 'audio-transport-time', title, detail })
    return false
  }

  const commitStart = (text: string) => {
    const typed = read(text, 'start')
    if (typed === null) return false
    const at = keepInClip(typed, 'Start')
    if (selection) {
      if (at >= selection.end)
        return refuse(
          'Start must come before End',
          `End is at ${fmt(selection.end)}. Type an earlier start, or move End first.`,
        )
      props.onSelection({ start: at, end: selection.end })
    }
    props.onCursor(at)
    return true
  }
  const commitEnd = (text: string) => {
    const typed = read(text, 'end')
    if (typed === null) return false
    const at = keepInClip(typed, 'End')
    const start = selection?.start ?? cursor
    if (at <= start)
      return refuse('End must come after Start', `Start is at ${fmt(start)}. Type a later time.`)
    props.onSelection({ start, end: at })
    return true
  }
  const commitLength = (text: string) => {
    const typed = read(text, 'length')
    if (typed === null) return false
    const start = selection?.start ?? cursor
    if (typed <= 0) return refuse('Length must be more than zero', HOW_TO_TYPE)
    let end = start + typed
    if (end > length) {
      if (start >= length)
        return refuse(
          'There is nothing after Start to select',
          'Move Start earlier, or click the waveform where the selection should begin.',
        )
      end = length
      notify({
        kind: 'warning',
        id: 'audio-transport-time',
        title: 'Length shortened to fit',
        detail: `The clip ends at ${fmt(length)}, so the selection ends there.`,
      })
    }
    props.onSelection({ start, end })
    return true
  }

  // Mute remembers the volume to go back to
  const unmuted = useRef(props.volume || 1)
  useEffect(() => {
    if (props.volume > 0) unmuted.current = props.volume
  }, [props.volume])
  const VolumeIcon = props.volume === 0 ? VolumeX : props.volume < 0.5 ? Volume1 : Volume2
  const pct = Math.round(props.volume * 100)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className={`${primaryButton} min-w-26`}
            onClick={props.onPlayPause}
            disabled={empty}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? (
              <Pause className="size-4" aria-hidden fill="currentColor" />
            ) : (
              <Play className="size-4" aria-hidden fill="currentColor" />
            )}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            className={iconButton}
            onClick={props.onStop}
            disabled={empty}
            aria-label="Stop"
            title="Stop and go back to the cursor"
          >
            <Square className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconButton}
            onClick={() => props.onJump('start')}
            disabled={empty}
            aria-label="Jump to start"
            title="Jump to start"
          >
            <SkipBack className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconButton}
            onClick={() => props.onJump('end')}
            disabled={empty}
            aria-label="Jump to end"
            title="Jump to end"
          >
            <SkipForward className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={loop ? iconButtonOn : iconButton}
            onClick={props.onToggleLoop}
            disabled={empty}
            aria-pressed={loop}
            aria-label="Loop"
            title={
              loop
                ? 'Loop is on: playback repeats'
                : 'Loop: repeat the selection, or the whole clip'
            }
          >
            <Repeat className="size-4" aria-hidden />
          </button>
        </div>

        <p className="font-mono text-sm text-ink tabular-nums">
          <span className="sr-only">Position </span>
          <span ref={posRef} role="timer" aria-live="off" />
          <span className="text-ink-3"> / {formatTime(length / sr, 2)}</span>
        </p>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            className={`${iconButton} border-transparent shadow-none`}
            onClick={() => props.onVolume(props.volume > 0 ? 0 : unmuted.current)}
            aria-label={props.volume > 0 ? 'Mute' : 'Unmute'}
            title={props.volume > 0 ? 'Mute playback' : 'Unmute playback'}
          >
            <VolumeIcon className="size-4" aria-hidden />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={pct}
            onChange={(e) => props.onVolume(Number(e.target.value) / 100)}
            aria-label="Playback volume"
            aria-valuetext={`${pct}%`}
            title={`Playback volume: ${pct}% (the exported file isn't changed)`}
            className="h-10 w-24 cursor-pointer sm:w-28"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
        <TimeField
          label="Start"
          value={fmt(selection?.start ?? cursor)}
          onCommit={commitStart}
          disabled={empty}
          help={
            <>
              {HOW_TO_TYPE} Press Enter to apply. With nothing selected, Start moves the cursor and
              End or Length make a selection from it.
            </>
          }
        />
        <TimeField
          label="End"
          value={selection ? fmt(selection.end) : ''}
          onCommit={commitEnd}
          disabled={empty}
        />
        <TimeField
          label="Length"
          value={selection ? fmt(selection.end - selection.start) : ''}
          onCommit={commitLength}
          disabled={empty}
          help="Changing Length moves End; Start stays where it is."
        />
      </div>
    </div>
  )
}

/**
 * A time box that applies on Enter or when it loses focus. Escape puts the
 * old value back. A refused value stays, marked invalid, until it's edited.
 */
function TimeField({
  label,
  value,
  onCommit,
  disabled,
  help,
}: {
  label: string
  value: string
  /** True when applied; false keeps the text and marks it invalid */
  onCommit: (text: string) => boolean
  disabled: boolean
  help?: ReactNode
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const [focused, setFocused] = useState(false)
  // A refused or half-typed time is dropped when the value changes from elsewhere
  // (the waveform, the other boxes, an edit), unless someone is typing in this box
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    if (draft !== null && !focused) {
      setDraft(null)
      setInvalid(false)
    }
  }
  const commit = () => {
    if (draft === null) return
    // Unchanged, or emptied: nothing to do
    if (draft.trim() === value || draft.trim() === '') {
      setDraft(null)
      setInvalid(false)
      return
    }
    if (onCommit(draft)) {
      setDraft(null)
      setInvalid(false)
    } else setInvalid(true)
  }
  return (
    <Field label={label} help={help}>
      {(id) => (
        <input
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder={value ? undefined : 'm:ss.000'}
          className={`${inputClass} tabular-nums`}
          value={draft ?? value}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(e) => {
            setDraft(e.target.value)
            setInvalid(false)
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            commit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            else if (e.key === 'Escape' && draft !== null) {
              e.stopPropagation()
              setDraft(null)
              setInvalid(false)
            }
          }}
        />
      )}
    </Field>
  )
}
