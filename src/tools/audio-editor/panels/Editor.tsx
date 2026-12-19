import { FileAudio, FolderOpen, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SettingsTab } from '../../../components/SettingsTabs'
import { useToast } from '../../../components/toastContext'
import { SettingsArea, Workspace } from '../../../components/ToolLayout'
import { formatDuration } from '../../../lib/format'
import { smallButton } from '../../../lib/formStyles'
import { AUDIO_ACCEPT } from '../accept'
import type { EditorDoc } from '../editorState'
import {
  countOptions,
  DEFAULT_FX,
  DEFAULT_OPTIONS,
  type EditorOptions,
  type FxSettings,
} from '../fxSettings'
import { clipDuration, sliceClip, spanLength, type Clip } from '../lib/clip'
import { insertClip, keepOnly, removeSpan, replaceSpan } from '../lib/edits'
import { countExportAdvanced, DEFAULT_EXPORT, type ExportOptions } from '../lib/exportPlan'
import type { Tags } from '../lib/decode'
import { formatTime } from '../lib/timecode'
import { isMac, shortcutFor, type ShortcutAction } from '../shortcuts'
import { Transport } from '../Transport'
import { useEditor } from '../useEditor'
import { Waveform, type WaveformHandle } from '../Waveform'
import { AdvancedPanel } from './AdvancedPanel'
import { BasicPanel } from './BasicPanel'
import { InlineConfirm } from './common'
import { ExportPanel } from './ExportPanel'
import { Toolbar, type ToolbarActions } from './Toolbar'
import type { PanelProps, Setter } from './types'

/** Typing in these shouldn't trigger shortcuts */
function isTyping(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement)
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(el.type)
  return false
}

/** Space belongs to these (it presses a button, ticks a box…) */
function ownsSpace(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return Boolean(
    el.closest(
      'button, a[href], summary, input, [role="button"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"]',
    ),
  )
}

function channelsName(n: number): string {
  return n === 1 ? 'Mono' : n === 2 ? 'Stereo' : `${n} channels`
}

/** The editor for one open file: waveform, playback, edits, settings and export */
export function Editor({
  doc,
  clipboard,
  setClipboard,
  onOpenFile,
  onClose,
  opening,
}: {
  doc: EditorDoc
  clipboard: Clip | null
  setClipboard: (c: Clip | null) => void
  onOpenFile: (file: File) => void
  onClose: () => void
  /** Another file is being opened */
  opening: boolean
}) {
  const notify = useToast()
  const editor = useEditor(doc.clip)
  const waveform = useRef<WaveformHandle | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const [confirm, setConfirm] = useState<'close' | 'open' | null>(null)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [fx, setFxState] = useState<FxSettings>(DEFAULT_FX)
  const [options, setOptions] = useState<EditorOptions>(DEFAULT_OPTIONS)
  const [exportOptions, setExportOptions] = useState<ExportOptions>(DEFAULT_EXPORT)
  const [tags, setTags] = useState<Tags>(doc.tags)
  const [mac] = useState(isMac)

  const { state } = editor
  const { clip, selection } = state

  const setFx: Setter<FxSettings> = useCallback(
    (key, value) => setFxState((o) => ({ ...o, [key]: value })),
    [],
  )
  const setOption: Setter<EditorOptions> = useCallback(
    (key, value) => setOptions((o) => ({ ...o, [key]: value })),
    [],
  )
  const setExport: Setter<ExportOptions> = useCallback(
    (key, value) => setExportOptions((o) => ({ ...o, [key]: value })),
    [],
  )

  // Ask before leaving with edits that haven't been exported
  useEffect(() => {
    if (!editor.dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editor.dirty])

  // ---- Edits used by the toolbar and shortcuts ----
  const crossfadeMs = options.crossfade ? 10 : 0

  const actions: ToolbarActions = {
    keepSelection: () =>
      void editor.applyEdit('keep', 'Keep selection', (s) => ({
        edit: keepOnly(s.clip, s.selection!),
        selection: null,
        cursor: 0,
      })),
    deleteSelection: () =>
      void editor.applyEdit('delete', 'Delete selection', (s) => ({
        edit: removeSpan(s.clip, s.selection!, crossfadeMs),
        selection: null,
        cursor: s.selection!.start,
      })),
    cut: () => {
      const sel = selection
      if (!sel) return
      setClipboard(sliceClip(clip, sel))
      void editor.applyEdit('cut', 'Cut', (s) => ({
        edit: removeSpan(s.clip, sel, crossfadeMs),
        selection: null,
        cursor: sel.start,
      }))
    },
    copy: () => {
      if (!selection) return
      setClipboard(sliceClip(clip, selection))
      editor.announce(
        `Copied ${formatTime(spanLength(selection) / clip.sampleRate)} of sound. Paste it with Paste.`,
      )
    },
    paste: () => {
      const copied = clipboard
      if (!copied) return
      void editor.applyEdit('paste', 'Paste', async (s) => {
        const other = await editor.fitClip(copied)
        const len = other.channels[0].length
        if (s.selection) {
          const at = s.selection.start
          return {
            edit: replaceSpan(s.clip, s.selection, other),
            selection: { start: at, end: at + len },
            cursor: at,
          }
        }
        return {
          edit: insertClip(s.clip, s.cursor, other),
          selection: { start: s.cursor, end: s.cursor + len },
          cursor: s.cursor,
        }
      })
    },
    addMarker: () => editor.addMarkerAt(editor.here()),
  }

  // ---- Keyboard shortcuts (the latest handlers, without re-subscribing) ----
  const onShortcut = useRef<(a: ShortcutAction) => boolean>(() => false)
  useEffect(() => {
    onShortcut.current = (a) => {
      const busy = Boolean(editor.busy)
      switch (a) {
        case 'play':
          editor.playPause()
          return true
        case 'undo':
          editor.undo()
          return true
        case 'redo':
          editor.redo()
          return true
        case 'delete':
          if (selection && !busy) actions.deleteSelection()
          return Boolean(selection)
        case 'cut':
          if (!selection) return false
          if (!busy) actions.cut()
          return true
        case 'copy':
          if (!selection) return false
          actions.copy()
          return true
        case 'paste':
          if (!clipboard) return false
          if (!busy) actions.paste()
          return true
        case 'selectAll':
          editor.selectAll()
          return true
        case 'clearSelection':
          if (!selection) return false
          editor.setSelection(null)
          return true
        case 'marker':
          if (!busy) actions.addMarker()
          return true
        case 'loop':
          editor.toggleLoop()
          return true
        case 'zoomIn':
          waveform.current?.zoomIn()
          return true
        case 'zoomOut':
          waveform.current?.zoomOut()
          return true
        case 'zoomFit':
          waveform.current?.zoomFit()
          return true
      }
    }
  })
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return
      const action = shortcutFor(e)
      if (!action) return
      const target = document.activeElement
      if (isTyping(target)) return
      if (action === 'play' && ownsSpace(target)) return
      // Let the browser copy text someone has selected on the page
      if ((action === 'copy' || action === 'cut') && String(window.getSelection() ?? '')) return
      if (onShortcut.current(action)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- Header actions ----
  function askOpen() {
    if (editor.dirty) setConfirm('open')
    else fileInput.current?.click()
  }
  function askClose() {
    if (editor.dirty) setConfirm('close')
    else onClose()
  }

  const panelProps: PanelProps = {
    editor,
    doc,
    fx,
    setFx,
    options,
    setOption,
    exportOptions,
    setExport,
    tags,
    setTags,
    loadExport: setExportOptions,
    waveform,
    notify,
  }

  const meta = [
    doc.format,
    formatDuration(clipDuration(clip)),
    channelsName(clip.channels.length),
    `${(clip.sampleRate / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} kHz`,
  ]

  return (
    <div className="space-y-8">
      <section
        aria-label={`Editing ${doc.name}`}
        className="space-y-4 rounded-xl border border-line bg-surface p-3 shadow-card sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text">
              <FileAudio aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-semibold" title={doc.name}>
                {doc.name}
              </h2>
              <p className="text-sm text-ink-2">{meta.join(' · ')}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              ref={openButton}
              type="button"
              className={smallButton}
              onClick={askOpen}
              disabled={opening}
            >
              <FolderOpen aria-hidden="true" className="size-4" />
              Open another file
            </button>
            <button ref={closeButton} type="button" className={smallButton} onClick={askClose}>
              <X aria-hidden="true" className="size-4" />
              Close
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept={AUDIO_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) onOpenFile(f)
            }}
          />
        </div>
        {confirm && (
          <InlineConfirm
            title={
              confirm === 'close'
                ? `Close “${doc.name}”?`
                : `Open another file instead of “${doc.name}”?`
            }
            detail="Edits since you last exported will be lost, and Undo won’t bring them back. Export first to keep them."
            confirmLabel={confirm === 'close' ? 'Close without exporting' : 'Choose another file'}
            onCancel={() => {
              const back = confirm === 'close' ? closeButton : openButton
              setConfirm(null)
              requestAnimationFrame(() => back.current?.focus())
            }}
            onConfirm={() => {
              const was = confirm
              setConfirm(null)
              if (was === 'close') onClose()
              else fileInput.current?.click()
            }}
          />
        )}

        <Waveform
          ref={waveform}
          clip={clip}
          selection={selection}
          onSelection={editor.setSelection}
          cursor={state.cursor}
          onCursor={editor.setCursor}
          getPlayhead={editor.getPlayhead}
          playing={editor.playing}
          markers={state.markers}
          onMarkerMove={editor.moveMarker}
          snapToZero={options.snapToZero}
          label={doc.name}
        />
        <Transport
          playing={editor.playing}
          loop={editor.loop}
          sampleRate={clip.sampleRate}
          length={clip.channels[0].length}
          cursor={state.cursor}
          selection={selection}
          getPlayhead={editor.getPlayhead}
          onPlayPause={editor.playPause}
          onStop={editor.stop}
          onToggleLoop={editor.toggleLoop}
          onJump={editor.jump}
          onSelection={editor.setSelection}
          onCursor={editor.setCursor}
          volume={editor.volume}
          onVolume={editor.setVolume}
        />
        <div className="border-t border-line pt-4">
          <Toolbar editor={editor} actions={actions} hasClipboard={Boolean(clipboard)} mac={mac} />
          <p role="status" className="mt-2 min-h-5 text-sm text-ink-3">
            {editor.announcement}
          </p>
        </div>
      </section>

      <Workspace
        main={
          <SettingsArea
            idPrefix="ae"
            tab={tab}
            onTab={setTab}
            advancedCount={countExportAdvanced(exportOptions) + countOptions(options)}
            help="Basic has the everyday edits: trim, fades and volume. Advanced has cut and paste, loudness, EQ, compressor, noise reduction, speed and pitch, channels, markers and more export settings. Edits change the selection, or the whole clip when nothing is selected."
            onReset={() => {
              setFxState(DEFAULT_FX)
              setOptions(DEFAULT_OPTIONS)
              setExportOptions({ ...DEFAULT_EXPORT })
              notify({
                kind: 'info',
                id: 'ae-reset',
                title: 'Settings are back to the defaults',
                detail: 'Your edits and song tags are kept.',
              })
            }}
          >
            {tab === 'basic' ? <BasicPanel {...panelProps} /> : <AdvancedPanel {...panelProps} />}
          </SettingsArea>
        }
        side={
          <ExportPanel
            editor={editor}
            doc={doc}
            options={exportOptions}
            setOption={setExport}
            tags={tags}
            onProblem={() => setTab('advanced')}
          />
        }
      />
    </div>
  )
}
