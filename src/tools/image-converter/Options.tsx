import { cardClass, Field, Section, SectionHeading } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { choiceClass, inputClass } from '../../lib/formStyles'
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
      <fieldset className={cardClass}>
        <SectionHeading
          title="Convert to"
          help="WebP is the best all-rounder for websites. JPG opens anywhere, including old software. PNG never loses detail, so it suits screenshots and logos but is large for photos. AVIF is the smallest, but older apps can't open it."
        />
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
                className={choiceClass(on, unavailable ? 'cursor-not-allowed opacity-50' : '')}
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
                <span className="font-semibold">{f.label}</span>
                <span className="text-xs text-ink-2">
                  {unavailable ? "This browser can't save it" : f.note}
                </span>
              </label>
            )
          })}
        </div>
        {options.format === 'keep' && (
          <p className="mt-3 text-xs text-ink-3">
            JPG, PNG, WebP and AVIF stay as they are. HEIC becomes JPG; GIF, BMP, TIFF and SVG
            become PNG.
          </p>
        )}
        {options.format === 'ico' && (
          <p className="mt-3 text-xs text-ink-3">
            Each icon holds several sizes (set them under Advanced). Non-square pictures are centred
            on a transparent square.
          </p>
        )}
      </fieldset>

      {showQuality && (
        <Section title="Quality">
          <Field
            help="Quality trades detail for file size. Below about 60, edges get blurry and blocky. 100 makes much bigger files that look almost the same as 90."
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
                className="h-6 w-full cursor-pointer accent-accent disabled:cursor-not-allowed"
              />
            )}
          </Field>
        </Section>
      )}

      <Section title="Size">
        <Field
          label="Resize"
          help="Smaller pictures make much smaller files. For phones and most websites, 1600 to 2000 px on the long side is plenty."
        >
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
              <NumberInput
                id={id}
                name="Percent"
                fallback={100}
                min={1}
                max={1000}
                value={options.percent}
                onChange={(v) => set('percent', v)}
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
              <NumberInput
                id={id}
                name="Width"
                fallback={1}
                min={1}
                value={options.width}
                onChange={(v) => set('width', v)}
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
              <NumberInput
                id={id}
                name="Height"
                fallback={1}
                min={1}
                value={options.height}
                onChange={(v) => set('height', v)}
              />
            )}
          </Field>
        )}
        {options.resize === 'fit' && (
          <p className="text-xs text-ink-3 sm:col-span-2">
            Keeps the shape and fits inside the box. To fill the box exactly (crop or pad), see
            Advanced.
          </p>
        )}
        {options.resize !== 'none' && options.advanced.noEnlarge && (
          <p className="text-xs text-ink-3 sm:col-span-2">
            Small images are never made bigger. You can change that under Advanced.
          </p>
        )}
      </Section>

      <p className="text-xs text-ink-3">
        Converted images don't carry the camera's location or other photo details, so they're safe
        to share.
      </p>
    </div>
  )
}
