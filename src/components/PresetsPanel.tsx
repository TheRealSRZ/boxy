import { Save } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type { PresetStore } from '../lib/presets'
import { inputClass, smallButton } from '../lib/formStyles'
import { cardClass, SectionHeading } from './Form'
import { useToast } from './toastContext'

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
  const [confirming, setConfirming] = useState<string | null>(null)
  const notify = useToast()
  const nameId = useId()

  function save() {
    const n = name.trim()
    if (!n) return
    const replacing = presets.some((p) => p.name === n)
    try {
      setPresets(store.save(n, options))
    } catch {
      notify({
        kind: 'error',
        title: "Couldn't save the preset",
        detail: "This browser's storage is full or turned off (private windows can do this).",
      })
      return
    }
    notify({
      kind: 'success',
      id: 'preset',
      title: replacing ? `Updated "${n}"` : `Saved "${n}"`,
      detail: replacing ? 'The preset with this name now has your current settings.' : undefined,
    })
    setName('')
  }

  return (
    <fieldset className={cardClass}>
      <SectionHeading
        title={title}
        description={description}
        help="Presets live in this browser's storage. They stay after you close the page, but not in another browser or a private window. Saving with an existing name replaces that preset."
      />
      <label htmlFor={nameId} className="mb-1.5 block text-sm font-medium">
        Preset name
      </label>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <input
          id={nameId}
          placeholder="e.g. Holiday photos"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="submit"
          className={`${smallButton} min-h-10 shrink-0 whitespace-nowrap`}
          disabled={!name.trim()}
        >
          <Save aria-hidden="true" className="size-4" />
          Save preset
        </button>
      </form>
      {presets.length > 0 && (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line">
          {presets.map((p) => (
            <li key={p.name} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              <button
                type="button"
                className={smallButton}
                onClick={() => {
                  onLoad(p.options)
                  notify({ kind: 'success', id: 'preset', title: `Loaded "${p.name}"` })
                }}
              >
                Load
              </button>
              {confirming === p.name ? (
                <>
                  <button
                    type="button"
                    className={`${smallButton} border-danger-line bg-danger-soft text-danger hover:bg-danger-soft`}
                    onClick={() => {
                      setPresets(store.remove(p.name))
                      setConfirming(null)
                      notify({ kind: 'info', id: 'preset', title: `Deleted "${p.name}"` })
                    }}
                  >
                    Delete "{p.name}"
                  </button>
                  <button type="button" className={smallButton} onClick={() => setConfirming(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={`${smallButton} hover:border-danger-line hover:bg-danger-soft hover:text-danger`}
                  aria-label={`Delete preset ${p.name}`}
                  onClick={() => setConfirming(p.name)}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {children}
    </fieldset>
  )
}
