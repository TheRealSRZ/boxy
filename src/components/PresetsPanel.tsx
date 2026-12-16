import { useState, type ReactNode } from 'react'
import type { PresetStore } from '../lib/presets'
import { inputClass, smallButton } from '../lib/formStyles'

/** Save, load and delete named settings. `children` go under the list. */
export function PresetsPanel<T>({
  store,
  options,
  onLoad,
  title = 'Presets',
  description,
  children,
}: {
  store: PresetStore<T>
  options: T
  onLoad: (o: T) => void
  title?: string
  description: string
  children?: ReactNode
}) {
  const [presets, setPresets] = useState(store.load)
  const [name, setName] = useState('')
  const [note, setNote] = useState<string | null>(null)

  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <p className="-mt-1 mb-3 text-xs text-zinc-500">{description}</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          setPresets(store.save(name.trim(), options))
          setNote(`Saved "${name.trim()}".`)
          setName('')
        }}
      >
        <input
          aria-label="Preset name"
          placeholder="Preset name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="submit"
          className={`${smallButton} shrink-0 whitespace-nowrap`}
          disabled={!name.trim()}
        >
          Save preset
        </button>
      </form>
      {presets.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {presets.map((p) => (
            <li key={p.name} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <button
                type="button"
                className={smallButton}
                onClick={() => {
                  onLoad(p.options)
                  setNote(`Loaded "${p.name}".`)
                }}
              >
                Load
              </button>
              <button
                type="button"
                className={smallButton}
                aria-label={`Delete preset ${p.name}`}
                onClick={() => {
                  setPresets(store.remove(p.name))
                  setNote(`Deleted "${p.name}".`)
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p role="status" className="mt-2 text-xs text-zinc-500">
          {note}
        </p>
      )}
      {children}
    </fieldset>
  )
}
