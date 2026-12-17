/** Named settings saved in this browser's localStorage, shared by every tool. */
export interface Preset<T> {
  name: string
  options: T
}

export interface PresetStore<T> {
  load: () => Preset<T>[]
  /** Saves, replacing a preset with the same name */
  save: (name: string, options: T) => Preset<T>[]
  remove: (name: string) => Preset<T>[]
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Keep only saved values of the same kind as the defaults (a number where a
 * number belongs, and so on), so a damaged or tampered preset can't feed a
 * tool something it doesn't expect. localStorage is shared with every other
 * site on this origin (<user>.github.io/<other repo>/).
 */
export function matchShape<T>(defaults: T, saved: unknown): T {
  if (isPlainObject(defaults)) {
    if (!isPlainObject(saved)) return defaults
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(saved)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      out[key] = Object.hasOwn(defaults, key) ? matchShape(defaults[key], saved[key]) : saved[key]
    }
    for (const key of Object.keys(defaults)) if (!Object.hasOwn(out, key)) out[key] = defaults[key]
    return out as T
  }
  if (Array.isArray(defaults)) return (Array.isArray(saved) ? saved : defaults) as T
  if (typeof defaults === 'number')
    return (typeof saved === 'number' && Number.isFinite(saved) ? saved : defaults) as T
  if (typeof defaults === 'string' || typeof defaults === 'boolean')
    return (typeof saved === typeof defaults ? saved : defaults) as T
  return saved as T
}

/**
 * `upgrade` fills in settings added since a preset was saved, so old presets
 * keep working after a tool gains options.
 */
export function presetStore<T>(key: string, upgrade: (saved: Partial<T>) => T): PresetStore<T> {
  function load(): Preset<T>[] {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as Preset<Partial<T>>[]
      const defaults = upgrade({})
      return Array.isArray(raw)
        ? raw
            .filter((p) => p && typeof p.name === 'string')
            .map((p) => ({
              name: p.name,
              options: matchShape(defaults, upgrade(isPlainObject(p.options) ? p.options : {})),
            }))
        : []
    } catch {
      return []
    }
  }

  function store(list: Preset<T>[]): Preset<T>[] {
    localStorage.setItem(key, JSON.stringify(list))
    return list
  }

  return {
    load,
    save: (name, options) =>
      store(
        [...load().filter((p) => p.name !== name), { name, options }].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      ),
    remove: (name) => store(load().filter((p) => p.name !== name)),
  }
}
