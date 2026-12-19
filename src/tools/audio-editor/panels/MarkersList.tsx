import { Crosshair, Flag, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { cardClass, SectionHeading } from '../../../components/Form'
import { secondaryButton, textButton } from '../../../lib/formStyles'
import type { Marker } from '../lib/clip'
import { formatTime } from '../lib/timecode'
import { busyReason } from './text'
import { ActionButton } from './Tip'
import type { PanelProps } from './types'

const iconButton =
  'inline-flex size-9 max-sm:size-11 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent'

/** Markers: add, rename in place, jump to, delete. Each marker starts a new part for export. */
export function MarkersList({ editor, waveform }: PanelProps) {
  const { clip, markers } = editor.state
  const busy = busyReason(editor)
  const rate = clip.sampleRate

  return (
    <fieldset className={cardClass}>
      <SectionHeading
        title="Markers"
        description="Mark points to jump back to, or to split the export into one file per part."
        help="Press M while listening to drop a marker where it's playing. Drag a marker's flag on the waveform to move it. Markers move along when you cut or insert sound before them."
      />
      <div className="flex flex-wrap gap-2">
        <ActionButton
          icon={Flag}
          label={editor.playing ? 'Add marker where it’s playing' : 'Add marker at cursor'}
          shortcut="M"
          disabledReason={busy}
          className={secondaryButton}
          onClick={() => editor.addMarkerAt(editor.here())}
        />
        {markers.length > 0 && (
          <ActionButton
            icon={Trash2}
            label="Clear all markers"
            tip={`Remove all ${markers.length} markers (Undo brings them back)`}
            disabledReason={busy}
            className={`${textButton} min-h-10 hover:bg-danger-soft hover:text-danger`}
            onClick={editor.clearMarkers}
          />
        )}
      </div>
      {markers.length === 0 ? (
        <p className="mt-3 text-sm text-ink-3">No markers yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line">
          {markers.map((m) => (
            <MarkerRow
              key={m.id}
              marker={m}
              time={formatTime(m.at / rate)}
              onRename={(label) => editor.renameMarker(m.id, label)}
              onJump={() => {
                editor.setCursor(m.at)
                waveform.current?.reveal(m.at)
              }}
              onDelete={() => editor.deleteMarker(m.id)}
              disabled={Boolean(busy)}
            />
          ))}
        </ol>
      )}
    </fieldset>
  )
}

/** One marker; its name is edited in the same box (Enter saves, Escape cancels) */
function MarkerRow({
  marker,
  time,
  onRename,
  onJump,
  onDelete,
  disabled,
}: {
  marker: Marker
  time: string
  onRename: (label: string) => void
  onJump: () => void
  onDelete: () => void
  disabled: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(marker.label)
  const input = useRef<HTMLInputElement>(null)
  const nameButton = useRef<HTMLButtonElement>(null)

  function start() {
    setDraft(marker.label)
    setEditing(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }
  function finish(save: boolean) {
    if (save) {
      const v = draft.trim()
      if (v && v !== marker.label) onRename(v.slice(0, 100))
    }
    setEditing(false)
    requestAnimationFrame(() => nameButton.current?.focus())
  }

  return (
    <li className="flex items-center gap-2 px-3 py-1.5 text-sm">
      <span className="w-20 shrink-0 font-mono text-xs text-ink-2 tabular-nums">{time}</span>
      {/* Name and its edit box share one cell, so nothing moves when renaming */}
      <div className="grid h-9 min-w-0 flex-1">
        <button
          ref={nameButton}
          type="button"
          hidden={editing}
          onClick={start}
          disabled={disabled}
          aria-label={`Rename ${marker.label}`}
          className="group col-start-1 row-start-1 flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-2 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="truncate font-medium">{marker.label}</span>
          <Pencil
            aria-hidden="true"
            className="size-3.5 shrink-0 text-ink-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </button>
        <input
          ref={input}
          hidden={!editing}
          value={draft}
          maxLength={100}
          aria-label={`Name of the marker at ${time}`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => editing && finish(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              finish(true)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              finish(false)
            }
          }}
          className="col-start-1 row-start-1 h-9 min-w-0 rounded-md border border-input bg-surface px-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
        />
      </div>
      <ActionButton
        icon={Crosshair}
        label={`Go to ${marker.label}`}
        hideLabel
        className={iconButton}
        onClick={onJump}
      />
      <ActionButton
        icon={Trash2}
        label={`Delete ${marker.label}`}
        tip={`Delete ${marker.label} (Undo brings it back)`}
        hideLabel
        disabledReason={disabled ? 'Wait for the current edit to finish.' : null}
        className={`${iconButton} hover:bg-danger-soft hover:text-danger`}
        onClick={onDelete}
      />
    </li>
  )
}
