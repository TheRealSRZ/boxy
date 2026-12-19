import {
  ClipboardPaste,
  Copy,
  Crop,
  Flag,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { HelpTip } from '../../../components/HelpTip'
import { smallButton } from '../../../lib/formStyles'
import { keyLabel, SHORTCUT_LIST } from '../shortcuts'
import type { EditorApi } from '../useEditor'
import { busyReason, NEED_SELECTION } from './text'
import { ActionButton, Kbd } from './Tip'

/** Square 44 px buttons with only the icon on phones; icon and label from 640 px */
const toolButton = `${smallButton} max-sm:size-11 max-sm:px-0 sm:max-w-56`

export interface ToolbarActions {
  keepSelection: () => void
  deleteSelection: () => void
  cut: () => void
  copy: () => void
  paste: () => void
  addMarker: () => void
}

/** The most used edits, above the settings */
export function Toolbar({
  editor,
  actions,
  hasClipboard,
  mac,
}: {
  editor: EditorApi
  actions: ToolbarActions
  hasClipboard: boolean
  mac: boolean
}) {
  const busy = busyReason(editor)
  const sel = editor.state.selection
  const k = (combo: string) => keyLabel(combo, mac)

  const buttons: {
    icon: LucideIcon
    label: string
    tip?: string
    shortcut?: string
    reason: string | null
    onClick: () => void
  }[] = [
    {
      icon: Undo2,
      label: editor.undoLabel ? `Undo ${editor.undoLabel}` : 'Undo',
      shortcut: k('Mod+Z'),
      reason: busy ?? (editor.canUndo ? null : 'Nothing to undo yet.'),
      onClick: editor.undo,
    },
    {
      icon: Redo2,
      label: editor.redoLabel ? `Redo ${editor.redoLabel}` : 'Redo',
      shortcut: k('Mod+Shift+Z'),
      reason: busy ?? (editor.canRedo ? null : 'Nothing to redo.'),
      onClick: editor.redo,
    },
    {
      icon: Crop,
      label: 'Keep selection',
      tip: 'Keep only the selection and remove the rest',
      reason: busy ?? (sel ? null : NEED_SELECTION),
      onClick: actions.keepSelection,
    },
    {
      icon: Trash2,
      label: 'Delete selection',
      tip: 'Remove the selection and close the gap',
      shortcut: 'Delete',
      reason: busy ?? (sel ? null : NEED_SELECTION),
      onClick: actions.deleteSelection,
    },
    {
      icon: Scissors,
      label: 'Cut',
      tip: 'Cut the selection, to paste somewhere else',
      shortcut: k('Mod+X'),
      reason: busy ?? (sel ? null : NEED_SELECTION),
      onClick: actions.cut,
    },
    {
      icon: Copy,
      label: 'Copy',
      tip: 'Copy the selection, to paste somewhere else',
      shortcut: k('Mod+C'),
      reason: busy ?? (sel ? null : NEED_SELECTION),
      onClick: actions.copy,
    },
    {
      icon: ClipboardPaste,
      label: 'Paste',
      tip: sel
        ? 'Replace the selection with the copied sound'
        : 'Put the copied sound in at the cursor',
      shortcut: k('Mod+V'),
      reason: busy ?? (hasClipboard ? null : 'Cut or copy part of the sound first.'),
      onClick: actions.paste,
    },
    {
      icon: Flag,
      label: 'Add marker',
      tip: editor.playing ? 'Add a marker where it’s playing' : 'Add a marker at the cursor',
      shortcut: 'M',
      reason: busy,
      onClick: actions.addMarker,
    },
  ]

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Edit" className="flex flex-wrap gap-2">
        {buttons.map((b, i) => (
          <ActionButton
            key={i}
            icon={b.icon}
            label={b.label}
            tip={b.tip}
            shortcut={b.shortcut}
            disabledReason={b.reason}
            onClick={b.onClick}
            className={toolButton}
            labelClass="max-sm:sr-only"
          />
        ))}
      </div>
      <span className="ml-auto inline-flex items-center gap-1 text-sm text-ink-3 max-sm:hidden">
        <span>Shortcuts</span>
        <HelpTip label="Keyboard shortcuts">
          <span className="mb-1.5 block font-medium text-ink">Keyboard shortcuts</span>
          <span className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {SHORTCUT_LIST.map((s) => (
              <span key={s.what} className="contents">
                <span className="flex flex-wrap gap-1">
                  {s.keys.map((key) => (
                    <Kbd key={key}>{k(key)}</Kbd>
                  ))}
                </span>
                <span>{s.what}</span>
              </span>
            ))}
          </span>
        </HelpTip>
      </span>
    </div>
  )
}
