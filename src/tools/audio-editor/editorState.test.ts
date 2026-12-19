import { describe, expect, it } from 'vitest'
import { makeClip, type Edit, type Marker } from './lib/clip'
import {
  addMarker,
  applyEdit,
  clampOrNull,
  initialState,
  mapMarkers,
  markerParts,
  newMarker,
  playRange,
  previewSpan,
  tidySelection,
} from './editorState'
import { keyLabel, shortcutFor, type KeyLike } from './shortcuts'

const clip = (n: number, rate = 1000) => makeClip([new Float32Array(n)], rate)
const m = (id: number, at: number, label = `Marker ${id}`): Marker => ({ id, at, label })

describe('mapMarkers', () => {
  it('moves markers after a removal and drops ones inside it', () => {
    const out = mapMarkers([m(1, 10), m(2, 50), m(3, 100)], [{ at: 40, removed: 20, inserted: 0 }])
    expect(out).toEqual([m(1, 10), m(3, 80)])
  })

  it('keeps markers on the edges of a removed part', () => {
    const out = mapMarkers([m(1, 40), m(2, 60)], [{ at: 40, removed: 20, inserted: 0 }])
    expect(out).toEqual([m(1, 40), m(2, 40)])
  })

  it('pushes markers along after an insert', () => {
    const out = mapMarkers([m(1, 10), m(2, 30)], [{ at: 20, removed: 0, inserted: 5 }])
    expect(out).toEqual([m(1, 10), m(2, 35)])
  })

  it('applies several changes in order and keeps time order', () => {
    const out = mapMarkers(
      [m(2, 90), m(1, 5)],
      [
        { at: 0, removed: 10, inserted: 0 },
        { at: 50, removed: 0, inserted: 100 },
      ],
    )
    expect(out).toEqual([m(2, 180)])
  })
})

describe('applyEdit', () => {
  it('maps cursor, selection and markers and keeps them in the clip', () => {
    const s = {
      ...initialState(clip(100)),
      cursor: 90,
      selection: { start: 70, end: 95 },
      markers: [m(1, 20), m(2, 80)],
    }
    const edit: Edit = { clip: clip(50), changes: [{ at: 10, removed: 50, inserted: 0 }] }
    const next = applyEdit(s, edit)
    expect(next.clip).toBe(edit.clip)
    expect(next.cursor).toBe(40)
    expect(next.selection).toEqual({ start: 20, end: 45 })
    expect(next.markers).toEqual([m(2, 30)])
  })

  it('clears a selection that was cut out', () => {
    const s = { ...initialState(clip(100)), selection: { start: 20, end: 30 } }
    const next = applyEdit(s, { clip: clip(90), changes: [{ at: 20, removed: 10, inserted: 0 }] })
    expect(next.selection).toBeNull()
  })
})

describe('selection helpers', () => {
  it('tidies a backwards or out-of-range selection', () => {
    expect(tidySelection(clip(100), { start: 120, end: 40 })).toEqual({ start: 40, end: 100 })
    expect(tidySelection(clip(100), { start: 30, end: 30 })).toBeNull()
    expect(tidySelection(clip(100), null)).toBeNull()
  })

  it('clamps or drops spans', () => {
    expect(clampOrNull({ start: -5, end: 10 }, 8)).toEqual({ start: 0, end: 8 })
    expect(clampOrNull({ start: 9, end: 12 }, 8)).toBeNull()
  })
})

describe('markerParts', () => {
  it('splits at each marker inside the clip', () => {
    expect(markerParts(100, [m(1, 60), m(2, 25)])).toEqual([
      { start: 0, end: 25 },
      { start: 25, end: 60 },
      { start: 60, end: 100 },
    ])
  })

  it('ignores markers at the ends, duplicates and tiny parts', () => {
    expect(markerParts(100, [m(1, 0), m(2, 100), m(3, 50), m(4, 50), m(5, 52)], 5)).toEqual([
      { start: 0, end: 50 },
      { start: 52, end: 100 },
    ])
  })

  it('gives the whole clip without markers', () => {
    expect(markerParts(100, [])).toEqual([{ start: 0, end: 100 }])
  })
})

describe('markers', () => {
  it('names new markers with a free number and a new id', () => {
    expect(newMarker([], 5)).toEqual(m(1, 5))
    expect(newMarker([m(4, 1, 'Marker 2')], 9)).toEqual({ id: 5, at: 9, label: 'Marker 3' })
  })

  it('keeps markers sorted when adding', () => {
    expect(addMarker([m(1, 50)], 10).map((x) => x.at)).toEqual([10, 50])
  })
})

describe('playRange', () => {
  it('plays from the cursor to the end', () => {
    expect(playRange(100, null, 30, false)).toEqual({ from: 30, to: 100, loop: false })
    expect(playRange(100, null, 100, false)).toEqual({ from: 0, to: 100, loop: false })
  })

  it('plays the selection, from the cursor when it is inside', () => {
    const sel = { start: 20, end: 60 }
    expect(playRange(100, sel, 30, false)).toEqual({ from: 30, to: 60, loop: false })
    expect(playRange(100, sel, 80, false)).toEqual({ from: 20, to: 60, loop: false })
  })

  it('loops the whole selection or the whole clip', () => {
    expect(playRange(100, { start: 20, end: 60 }, 30, true)).toEqual({
      from: 20,
      to: 60,
      loop: true,
    })
    expect(playRange(100, null, 30, true)).toEqual({ from: 0, to: 100, loop: true })
  })
})

describe('previewSpan', () => {
  it('uses the selection, or the first 15 seconds', () => {
    expect(previewSpan(clip(100_000), { start: 10, end: 20 })).toEqual({ start: 10, end: 20 })
    expect(previewSpan(clip(100_000), null)).toEqual({ start: 0, end: 15_000 })
    expect(previewSpan(clip(5000), null)).toEqual({ start: 0, end: 5000 })
  })
})

describe('shortcutFor', () => {
  const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  })

  it('maps the editing keys', () => {
    expect(shortcutFor(key(' '))).toBe('play')
    expect(shortcutFor(key('z', { ctrlKey: true }))).toBe('undo')
    expect(shortcutFor(key('Z', { metaKey: true, shiftKey: true }))).toBe('redo')
    expect(shortcutFor(key('y', { ctrlKey: true }))).toBe('redo')
    expect(shortcutFor(key('Delete'))).toBe('delete')
    expect(shortcutFor(key('Backspace'))).toBe('delete')
    expect(shortcutFor(key('x', { metaKey: true }))).toBe('cut')
    expect(shortcutFor(key('c', { ctrlKey: true }))).toBe('copy')
    expect(shortcutFor(key('v', { ctrlKey: true }))).toBe('paste')
    expect(shortcutFor(key('a', { ctrlKey: true }))).toBe('selectAll')
    expect(shortcutFor(key('Escape'))).toBe('clearSelection')
    expect(shortcutFor(key('M'))).toBe('marker')
    expect(shortcutFor(key('l'))).toBe('loop')
    expect(shortcutFor(key('+'))).toBe('zoomIn')
    expect(shortcutFor(key('='))).toBe('zoomIn')
    expect(shortcutFor(key('-'))).toBe('zoomOut')
    expect(shortcutFor(key('0'))).toBe('zoomFit')
  })

  it('leaves browser and other keys alone', () => {
    expect(shortcutFor(key('=', { ctrlKey: true }))).toBeNull()
    expect(shortcutFor(key('0', { ctrlKey: true }))).toBeNull()
    expect(shortcutFor(key('m', { altKey: true }))).toBeNull()
    expect(shortcutFor(key('c', { ctrlKey: true, shiftKey: true }))).toBeNull()
    expect(shortcutFor(key('q'))).toBeNull()
  })

  it('shows keys for the platform', () => {
    expect(keyLabel('Mod+Z', true)).toBe('⌘Z')
    expect(keyLabel('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z')
    expect(keyLabel('M', true)).toBe('M')
  })
})
