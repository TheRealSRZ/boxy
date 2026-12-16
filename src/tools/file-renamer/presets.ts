import { DEFAULT_ADVANCED, DEFAULT_OPTIONS, type RenameOptions } from './logic'

export interface Preset {
  name: string
  options: RenameOptions
}

const KEY = 'boxy-renamer-presets'

/** Fill in any settings added since the preset was saved */
function upgrade(o: Partial<RenameOptions>): RenameOptions {
  return { ...DEFAULT_OPTIONS, ...o, advanced: { ...DEFAULT_ADVANCED, ...o.advanced } }
}

export function loadPresets(): Preset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Preset[]
    return Array.isArray(raw)
      ? raw
          .filter((p) => p && typeof p.name === 'string')
          .map((p) => ({ name: p.name, options: upgrade(p.options) }))
      : []
  } catch {
    return []
  }
}

function store(list: Preset[]): Preset[] {
  localStorage.setItem(KEY, JSON.stringify(list))
  return list
}

/** Saves, replacing a preset with the same name */
export function savePreset(name: string, options: RenameOptions): Preset[] {
  const list = loadPresets().filter((p) => p.name !== name)
  return store([...list, { name, options }].sort((a, b) => a.name.localeCompare(b.name)))
}

export function deletePreset(name: string): Preset[] {
  return store(loadPresets().filter((p) => p.name !== name))
}
