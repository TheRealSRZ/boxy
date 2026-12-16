import { Field, Section } from '../../components/Form'
import { inputClass, num } from '../../lib/formStyles'
import {
  FORMATS,
  type EncodableFormat,
  type ImageOptions,
  type OutputFormat,
  type ResizeMode,
} from './logic'

interface Props {
  options: ImageOptions
  onChange: (next: ImageOptions) => void
  /** Formats this browser can write; others are shown but can't be picked */
  support: Record<EncodableFormat, boolean> | null
}

const FORMAT_CHOICES: { id: OutputFormat; label: string; note: string }[] = [
  { id: 'webp', label: 'WebP', note: 'Small, for the web' },
  { id: 'jpeg', label: 'JPG', note: 'Photos, opens anywhere' },
  { id: 'png', label: 'PNG', note: 'Sharp, keeps transparency' },
  { id: 'avif', label: 'AVIF', note: 'Smallest, slower to save' },
  { id: 'ico', label: 'ICO', note: 'Windows and site icons' },
  { id: 'keep', label: 'Same as input', note: 'Re-save, resize or edit' },
]

const RESIZE: { id: ResizeMode; label: string }[] = [
  { id: 'none', label: 'Keep original size' },
  { id: 'percent', label: 'Scale by percent' },
  { id: 'fit', label: 'Fit inside a box' },
  { id: 'width', label: 'Set width' },
  { id: 'height', label: 'Set height' },
]

export function Options({ options, onChange, support }: Props) {
  const set = <K extends keyof ImageOptions>(key: K, value: ImageOptions[K]) =>
    onChange({ ...options, [key]: value })
  const showQuality = options.format === 'keep' || FORMATS[options.format].lossy
  const targeting = options.advanced.targetKB > 0

  return (
    <div className="space-y-4">
      <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <legend className="px-1 text-sm font-semibold">Convert to</legend>
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          role="radiogroup"
          aria-label="Format"
        >
          {FORMAT_CHOICES.map((f) => {
            const unavailable = f.id !== 'keep' && support !== null && !support[f.id]
            const on = options.format === f.id
            return (
              <label
                key={f.id}
                className={[
                  'flex cursor-pointer flex-col rounded-md border px-3 py-2 text-sm',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-blue-600',
                  on
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                    : 'border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/60',
                  unavailable ? 'cursor-not-allowed opacity-50' : '',
                ].join(' ')}
              >
                <input
                  type="radio"
                  name="image-format"
                  value={f.id}
                  className="sr-only"
                  checked={on}
                  disabled={unavailable}
                  onChange={() => set('format', f.id)}
                />
                <span className="font-medium">{f.label}</span>
                <span className="text-xs text-zinc-500">
                  {unavailable ? "This browser can't save it" : f.note}
                </span>
              </label>
            )
          })}
        </div>
        {options.format === 'keep' && (
          <p className="mt-2 text-xs text-zinc-500">
            JPG, PNG, WebP and AVIF stay as they are. HEIC becomes JPG; GIF, BMP, TIFF and SVG
            become PNG.
          </p>
        )}
        {options.format === 'ico' && (
          <p className="mt-2 text-xs text-zinc-500">
            Each icon holds several sizes (set them under Advanced). Non-square pictures are centred
            on a transparent square.
          </p>
        )}
      </fieldset>

      {showQuality && (
        <Section title="Quality">
          <Field
            label={`Quality: ${options.quality}`}
            hint={
              targeting
                ? `Off while a target file size (${options.advanced.targetKB} KB) is set under Advanced.`
                : 'Lower is smaller. 75 to 85 looks the same as the original for most photos. PNG ignores it.'
            }
          >
            {(id) => (
              <input
                id={id}
                type="range"
                min={1}
                max={100}
                value={options.quality}
                disabled={targeting}
                onChange={(e) => set('quality', Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            )}
          </Field>
        </Section>
      )}

      <Section title="Size">
        <Field label="Resize">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={options.resize}
              onChange={(e) => set('resize', e.target.value as ResizeMode)}
            >
              {RESIZE.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        {options.resize === 'percent' && (
          <Field label="Percent" hint="50 halves the width and height.">
            {(id) => (
              <input
                id={id}
                type="number"
                min={1}
                max={1000}
                className={inputClass}
                value={options.percent}
                onChange={(e) => set('percent', num(e.target.value, 100))}
              />
            )}
          </Field>
        )}
        {(options.resize === 'fit' || options.resize === 'width') && (
          <Field
            label="Width (px)"
            hint={options.resize === 'width' ? 'Height follows to keep the shape.' : undefined}
          >
            {(id) => (
              <input
                id={id}
                type="number"
                min={1}
                className={inputClass}
                value={options.width}
                onChange={(e) => set('width', num(e.target.value, 1))}
              />
            )}
          </Field>
        )}
        {(options.resize === 'fit' || options.resize === 'height') && (
          <Field
            label="Height (px)"
            hint={options.resize === 'height' ? 'Width follows to keep the shape.' : undefined}
          >
            {(id) => (
              <input
                id={id}
                type="number"
                min={1}
                className={inputClass}
                value={options.height}
                onChange={(e) => set('height', num(e.target.value, 1))}
              />
            )}
          </Field>
        )}
        {options.resize === 'fit' && (
          <p className="text-xs text-zinc-500 sm:col-span-2">
            Keeps the shape and fits inside the box. To fill the box exactly (crop or pad), see
            Advanced.
          </p>
        )}
        {options.resize !== 'none' && options.advanced.noEnlarge && (
          <p className="text-xs text-zinc-500 sm:col-span-2">
            Small images are never made bigger. You can change that under Advanced.
          </p>
        )}
      </Section>

      <p className="text-xs text-zinc-500">
        Converted images don't carry the camera's location or other photo details, so they're safe
        to share.
      </p>
    </div>
  )
}
