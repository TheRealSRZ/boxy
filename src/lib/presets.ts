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

/**
 * `upgrade` fills in settings added since a preset was saved, so old presets
 * keep working after a tool gains options.
 */
export function presetStore<T>(key: string, upgrade: (saved: Partial<T>) => T): PresetStore<T> {
  function load(): Preset<T>[] {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as Preset<Partial<T>>[]
      return Array.isArray(raw)
        ? raw
            .filter((p) => p && typeof p.name === 'string')
            .map((p) => ({ name: p.name, options: upgrade(p.options ?? {}) }))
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
