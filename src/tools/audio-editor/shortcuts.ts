/** The editor's keyboard shortcuts. Pure, so they can be unit tested. */

export type ShortcutAction =
  | 'play'
  | 'undo'
  | 'redo'
  | 'delete'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'clearSelection'
  | 'marker'
  | 'loop'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomFit'

export interface KeyLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/** The action for a key press, or null when it isn't one of ours */
export function shortcutFor(e: KeyLike): ShortcutAction | null {
  if (e.altKey) return null
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (mod) {
    if (key === 'z') return e.shiftKey ? 'redo' : 'undo'
    if (key === 'y' && !e.shiftKey) return 'redo'
    if (e.shiftKey) return null
    if (key === 'x') return 'cut'
    if (key === 'c') return 'copy'
    if (key === 'v') return 'paste'
    if (key === 'a') return 'selectAll'
    // Ctrl + and Ctrl - stay the browser's page zoom
    return null
  }
  switch (key) {
    case ' ':
      return e.shiftKey ? null : 'play'
    case 'Delete':
    case 'Backspace':
      return 'delete'
    case 'Escape':
      return 'clearSelection'
    case 'm':
      return 'marker'
    case 'l':
      return 'loop'
    case '+':
    case '=':
      return 'zoomIn'
    case '-':
    case '_':
      return 'zoomOut'
    case '0':
      return 'zoomFit'
    default:
      return null
  }
}

/** Shortcut keys as shown in tooltips and the shortcuts list */
export function keyLabel(combo: string, mac: boolean): string {
  return combo
    .replace('Mod+Shift+', mac ? '⇧⌘' : 'Ctrl+Shift+')
    .replace('Mod+', mac ? '⌘' : 'Ctrl+')
}

/** Every shortcut, for the "Keyboard shortcuts" list */
export const SHORTCUT_LIST: { keys: string[]; what: string }[] = [
  { keys: ['Space'], what: 'Play or pause' },
  { keys: ['Mod+Z'], what: 'Undo' },
  { keys: ['Mod+Shift+Z', 'Ctrl+Y'], what: 'Redo' },
  { keys: ['Delete'], what: 'Delete the selection' },
  { keys: ['Mod+X'], what: 'Cut' },
  { keys: ['Mod+C'], what: 'Copy' },
  { keys: ['Mod+V'], what: 'Paste at the cursor' },
  { keys: ['Mod+A'], what: 'Select everything' },
  { keys: ['Esc'], what: 'Clear the selection' },
  { keys: ['M'], what: 'Add a marker' },
  { keys: ['L'], what: 'Loop on or off' },
  { keys: ['+', '−'], what: 'Zoom in or out' },
  { keys: ['0'], what: 'Fit the whole clip' },
]

/** Apple keyboards say ⌘ */
export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false
  const p =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    ''
  return /mac|iphone|ipad/i.test(p)
}
