/**
 * The editor's state and actions: the clip, selection, cursor and markers in
 * undo history, the player, and a runner for edits that shows a busy state
 * (and progress, and Cancel) while they work.
 */
import { createElement, useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../../components/toastContext'
import {
  AudioEditError,
  clampSpan,
  clipLength,
  sliceClip,
  spanLength,
  type Clip,
  type Edit,
  type Span,
} from './lib/clip'
import { matchChannels, replaceSpan } from './lib/edits'
import { CancelledError } from './lib/exporter'
import { History } from './lib/history'
import { Player } from './lib/player'
import {
  addMarker,
  applyEdit,
  initialState,
  playRange,
  previewSpan,
  stateArrays,
  tidySelection,
  type EditorState,
} from './editorState'
import { resampleClip } from './resample'
import { textButton } from '../../lib/formStyles'

export interface Busy {
  /** Which control started it, so its section shows the progress */
  key: string
  label: string
  /** 0..1, or null when unknown */
  fraction: number | null
  /** e.g. "Downloading the effects engine…" */
  note?: string
}

export interface RunContext {
  signal: AbortSignal
  progress: (fraction: number | null, note?: string) => void
}

/** What a structural edit returns: the edit, and where the selection and cursor go */
export interface EditResult {
  edit: Edit
  selection?: Span | null
  cursor?: number
}

/** Wait until the browser has painted, so a busy state shows before heavy work */
const nextPaint = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))

function isCancel(e: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted ||
    e instanceof CancelledError ||
    (e instanceof DOMException && e.name === 'AbortError')
  )
}

interface HistoryStore {
  first: EditorState
  history: History<EditorState> | null
}

/** What rendering needs to know about the undo history */
interface HistoryView {
  state: EditorState
  canUndo: boolean
  canRedo: boolean
  undoLabel: string | null
  redoLabel: string | null
}

/** The editor's history, made on first use */
function hist(store: { current: HistoryStore }): History<EditorState> {
  return (store.current.history ??= new History(store.current.first, stateArrays))
}

function viewOf(h: History<EditorState>): HistoryView {
  return {
    state: h.current,
    canUndo: h.canUndo,
    canRedo: h.canRedo,
    undoLabel: h.undoLabel,
    redoLabel: h.redoLabel,
  }
}

export function useEditor(initialClip: Clip) {
  const notify = useToast()
  const [first] = useState(() => initialState(initialClip))
  // Undo history: a mutable object for the editor's lifetime, used only in callbacks.
  // What rendering needs from it is copied into `view` after every change.
  const store = useRef<HistoryStore>({ first, history: null })
  const [view, setView] = useState<HistoryView>(() => ({
    state: first,
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
  }))
  const state = view.state
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [volume, setVolumeState] = useState(1)
  const [busy, setBusy] = useState<Busy | null>(null)
  const [announcement, setAnnouncement] = useState('')
  /** The clip as it was when last exported (or opened): edits after it are unsaved */
  const [savedClip, setSavedClip] = useState<Clip>(initialClip)
  const player = useRef<Player | null>(null)
  const abort = useRef<AbortController | null>(null)
  const running = useRef(false)
  /** The loop flag for callbacks, which shouldn't change identity with it */
  const loopRef = useRef(false)

  // One player while the editor is open; its sound is freed on close
  useEffect(() => {
    const p = new Player()
    p.onChange = setPlaying
    player.current = p
    return () => {
      abort.current?.abort()
      p.onChange = null
      p.dispose()
      if (player.current === p) player.current = null
    }
  }, [])

  // The player always has the clip being edited
  useEffect(() => {
    player.current?.setClip(state.clip)
  }, [state.clip])

  /** Say something to screen readers (and show it in the status line) */
  const announce = useCallback((text: string) => {
    setAnnouncement(text)
  }, [])

  /** A new undo step */
  const commit = useCallback((next: EditorState, label: string) => {
    hist(store).push(next, label)
    setView(viewOf(hist(store)))
  }, [])

  /** Change the current state without an undo step (selection, cursor, dragged markers) */
  const replace = useCallback((change: Partial<EditorState>) => {
    const next = { ...hist(store).current, ...change }
    hist(store).replace(next)
    setView(viewOf(hist(store)))
  }, [])

  const report = useCallback(
    (e: unknown, label: string, signal: AbortSignal) => {
      if (isCancel(e, signal)) {
        notify({ kind: 'info', id: 'editor-run', title: `Stopped: ${label}` })
        return
      }
      if (e instanceof AudioEditError) {
        notify({
          kind: 'error',
          id: 'editor-run',
          title: `${label} didn't work`,
          detail: e.message,
        })
        return
      }
      console.error(e)
      const details = `${label}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`
      notify({
        kind: 'error',
        id: 'editor-run',
        title: `${label} didn't work`,
        detail: createElement(
          'span',
          null,
          'Something unexpected went wrong. Try again, or reload the page if it keeps happening. ',
          createElement(
            'button',
            {
              type: 'button',
              className: `${textButton} -ml-1.5 underline`,
              onClick: () => void navigator.clipboard?.writeText(details),
            },
            'Copy error details',
          ),
        ),
      })
    },
    [notify],
  )

  /**
   * Run some work with a busy state. Heavy work starts after the next paint,
   * so the page shows it's busy first. One job at a time.
   */
  const run = useCallback(
    async <T>(
      key: string,
      label: string,
      work: (ctx: RunContext) => Promise<T> | T,
    ): Promise<T | undefined> => {
      if (running.current) return undefined
      running.current = true
      const controller = new AbortController()
      abort.current = controller
      setBusy({ key, label, fraction: null })
      try {
        await nextPaint()
        return await work({
          signal: controller.signal,
          progress: (fraction, note) =>
            setBusy((b) => (b && b.key === key ? { ...b, fraction, note } : b)),
        })
      } catch (e) {
        report(e, label, controller.signal)
        return undefined
      } finally {
        running.current = false
        if (abort.current === controller) abort.current = null
        setBusy(null)
      }
    },
    [report],
  )

  const cancel = useCallback(() => abort.current?.abort(), [])

  /** An effect that keeps the length, on the selection or (none) the whole clip */
  const applyFx = useCallback(
    (
      key: string,
      label: string,
      fn: (c: Clip, span: Span | null, rc: RunContext) => Clip | Promise<Clip>,
    ) =>
      run(key, label, async (rc) => {
        const s = hist(store).current
        const clip = await fn(s.clip, s.selection, rc)
        if (rc.signal.aborted) throw new CancelledError('Cancelled')
        commit({ ...s, clip }, label)
        announce(`${label} done`)
        return clip
      }),
    [run, commit, announce],
  )

  /** An edit that may change the length; markers and the cursor follow the sound */
  const applyEdit_ = useCallback(
    (
      key: string,
      label: string,
      fn: (s: EditorState, rc: RunContext) => EditResult | Promise<EditResult>,
    ) =>
      run(key, label, async (rc) => {
        const s = hist(store).current
        const r = await fn(s, rc)
        if (rc.signal.aborted) throw new CancelledError('Cancelled')
        const next = applyEdit(s, r.edit)
        if (r.selection !== undefined) next.selection = tidySelection(r.edit.clip, r.selection)
        if (r.cursor !== undefined) next.cursor = Math.min(clipLength(r.edit.clip), r.cursor)
        commit(next, label)
        announce(`${label} done`)
        return r
      }),
    [run, commit, announce],
  )

  /**
   * An effect worked out on a copy of the selection (or the whole clip), such
   * as ffmpeg's speed change, which may come back longer or shorter.
   */
  const applyToSlice = useCallback(
    (key: string, label: string, fn: (slice: Clip, rc: RunContext) => Promise<Clip>) =>
      applyEdit_(key, label, async (s, rc) => {
        const span = clampSpan(s.clip, s.selection)
        const out = await fn(sliceClip(s.clip, span), rc)
        const fitted = matchChannels(out, s.clip.channels.length)
        const edit = replaceSpan(s.clip, span, fitted)
        const len = clipLength(fitted)
        return {
          edit,
          selection: s.selection ? { start: span.start, end: span.start + len } : null,
          cursor: s.selection ? span.start : Math.min(s.cursor, clipLength(edit.clip)),
        }
      }),
    [applyEdit_],
  )

  /** Change the whole clip without changing its length (channels) */
  const applyWhole = useCallback(
    (key: string, label: string, fn: (c: Clip) => Clip) =>
      run(key, label, () => {
        const s = hist(store).current
        commit({ ...s, clip: fn(s.clip) }, label)
        announce(`${label} done`)
      }),
    [run, commit, announce],
  )

  /**
   * Hear an effect before applying it: the processed selection, or the first
   * 15 seconds when nothing is selected. Only that part is processed.
   */
  const preview = useCallback(
    (key: string, label: string, fn: (slice: Clip, rc: RunContext) => Clip | Promise<Clip>) =>
      run(key, `Preview ${label.toLowerCase()}`, async (rc) => {
        const s = hist(store).current
        const span = previewSpan(s.clip, s.selection)
        if (spanLength(span) === 0) return
        const out = await fn(sliceClip(s.clip, span), rc)
        if (rc.signal.aborted) throw new CancelledError('Cancelled')
        player.current?.preview(out, span.start)
      }),
    [run],
  )

  // ---- History ----
  const undo = useCallback(() => {
    if (running.current || !hist(store).canUndo) return
    const label = hist(store).undoLabel
    hist(store).undo()
    setView(viewOf(hist(store)))
    announce(`Undid ${label ?? 'the last edit'}`)
  }, [announce])

  const redo = useCallback(() => {
    if (running.current || !hist(store).canRedo) return
    const label = hist(store).redoLabel
    hist(store).redo()
    setView(viewOf(hist(store)))
    announce(`Redid ${label ?? 'the edit'}`)
  }, [announce])

  // ---- Selection, cursor, markers ----
  const setSelection = useCallback(
    (span: Span | null) => replace({ selection: tidySelection(hist(store).current.clip, span) }),
    [replace],
  )
  const setCursor = useCallback(
    (at: number) =>
      replace({
        cursor: Math.max(0, Math.min(clipLength(hist(store).current.clip), Math.round(at))),
      }),
    [replace],
  )
  const selectAll = useCallback(() => {
    const n = clipLength(hist(store).current.clip)
    if (n > 0) replace({ selection: { start: 0, end: n } })
  }, [replace])

  const addMarkerAt = useCallback(
    (at: number) => {
      const s = hist(store).current
      commit({ ...s, markers: addMarker(s.markers, Math.round(at)) }, 'Add marker')
      announce('Marker added')
    },
    [commit, announce],
  )
  const renameMarker = useCallback(
    (id: number, label: string) => {
      const s = hist(store).current
      const old = s.markers.find((m) => m.id === id)
      if (!old || old.label === label) return
      commit(
        { ...s, markers: s.markers.map((m) => (m.id === id ? { ...m, label } : m)) },
        'Rename marker',
      )
    },
    [commit],
  )
  const deleteMarker = useCallback(
    (id: number) => {
      const s = hist(store).current
      const m = s.markers.find((x) => x.id === id)
      commit({ ...s, markers: s.markers.filter((x) => x.id !== id) }, 'Delete marker')
      announce(`Deleted ${m?.label ?? 'marker'}`)
    },
    [commit, announce],
  )
  const clearMarkers = useCallback(() => {
    const s = hist(store).current
    if (!s.markers.length) return
    commit({ ...s, markers: [] }, 'Clear markers')
    announce('All markers removed')
  }, [commit, announce])
  const moveMarker = useCallback(
    (id: number, at: number) => {
      const s = hist(store).current
      const n = clipLength(s.clip)
      replace({
        markers: s.markers
          .map((m) => (m.id === id ? { ...m, at: Math.max(0, Math.min(n, Math.round(at))) } : m))
          .sort((a, b) => a.at - b.at),
      })
    },
    [replace],
  )

  // ---- Playback ----
  const playFrom = useCallback((cursor: number) => {
    const s = hist(store).current
    player.current?.play(playRange(clipLength(s.clip), s.selection, cursor, loopRef.current))
  }, [])
  const playPause = useCallback(() => {
    const p = player.current
    if (!p) return
    if (p.playing) {
      p.pause()
      // Carry on from here next time
      const s = hist(store).current
      const at = Math.min(clipLength(s.clip), Math.round(p.position()))
      replace({ cursor: at })
      return
    }
    playFrom(hist(store).current.cursor)
  }, [playFrom, replace])

  const stop = useCallback(() => {
    player.current?.pause()
  }, [])

  const toggleLoop = useCallback(() => {
    const next = !loopRef.current
    loopRef.current = next
    setLoop(next)
    announce(next ? 'Loop on' : 'Loop off')
    const p = player.current
    if (p?.playing) {
      const at = Math.round(p.position())
      p.pause()
      const s = hist(store).current
      p.play(playRange(clipLength(s.clip), s.selection, at, next))
    }
  }, [announce])

  const jump = useCallback(
    (to: 'start' | 'end') => {
      const s = hist(store).current
      const at =
        to === 'start' ? (s.selection?.start ?? 0) : (s.selection?.end ?? clipLength(s.clip))
      replace({ cursor: at })
      if (player.current?.playing && to === 'start') playFrom(at)
      else if (player.current?.playing) player.current.pause()
    },
    [replace, playFrom],
  )

  const setVolume = useCallback((v: number) => {
    setVolumeState(v)
    player.current?.setVolume(v)
  }, [])

  const getPlayhead = useCallback(() => {
    const p = player.current
    return p && p.playing ? p.position() : null
  }, [])

  /** The playhead while playing, else the cursor (for "add marker") */
  const here = useCallback(() => {
    const p = player.current
    return p && p.playing ? Math.round(p.position()) : hist(store).current.cursor
  }, [])

  /** Bring another clip to this one's sample rate and channel count */
  const fitClip = useCallback(async (other: Clip) => {
    const s = hist(store).current
    const resampled = await resampleClip(other, s.clip.sampleRate)
    return matchChannels(resampled, s.clip.channels.length)
  }, [])

  const markSaved = useCallback((clip: Clip) => setSavedClip(clip), [])

  const dirty = state.clip !== savedClip

  return {
    state,
    playing,
    loop,
    volume,
    busy,
    announcement,
    dirty,
    canUndo: view.canUndo,
    canRedo: view.canRedo,
    undoLabel: view.undoLabel,
    redoLabel: view.redoLabel,
    run,
    cancel,
    applyFx,
    applyEdit: applyEdit_,
    applyToSlice,
    applyWhole,
    preview,
    undo,
    redo,
    setSelection,
    setCursor,
    selectAll,
    addMarkerAt,
    renameMarker,
    deleteMarker,
    clearMarkers,
    moveMarker,
    playPause,
    stop,
    toggleLoop,
    jump,
    setVolume,
    getPlayhead,
    here,
    fitClip,
    markSaved,
    announce,
  }
}

export type EditorApi = ReturnType<typeof useEditor>
