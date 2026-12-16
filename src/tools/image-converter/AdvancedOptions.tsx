import { useId, useRef } from 'react'
import { Check, Field, Section } from '../../components/Form'
import { PresetsPanel } from '../../components/PresetsPanel'
import { inputClass, num, smallButton } from '../../lib/formStyles'
import {
  DEFAULT_IMAGE_ADVANCED,
  FORMATS,
  parseSizeList,
  type AdvancedImageOptions as Adv,
  type Anchor,
  type FitMode,
  type ImageOptions,
  type InputKind,
  type Rotation,
  type Smoothing,
  resolveFormat,
} from './logic'
import { imagePresets } from './presets'
import type { TransparencyMode } from './transparency'

interface Props {
  options: ImageOptions
  onChange: (next: ImageOptions) => void
  /** Kinds of the files added, to tell whether "same as input" can be transparent */
  inputKinds: InputKind[]
}

const ANCHORS: Anchor[] = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
]

const FITS: { id: FitMode; label: string; note: string }[] = [
  { id: 'contain', label: 'Fit inside', note: 'Whole picture, may be smaller than the box' },
  { id: 'cover', label: 'Fill and crop', note: 'Exactly the box, edges trimmed' },
  { id: 'pad', label: 'Fit and pad', note: 'Exactly the box, bars added' },
  { id: 'stretch', label: 'Stretch', note: 'Exactly the box, shape changes' },
]

const TRANSPARENCY: { id: TransparencyMode; label: string; note: string }[] = [
  { id: 'off', label: 'Off', note: 'Keep every pixel solid' },
  { id: 'background', label: 'Remove background', note: 'Background becomes see-through' },
  { id: 'foreground', label: 'Remove foreground', note: 'Keep only the background' },
]

/** Chrome and Edge can pick any colour on screen */
interface EyeDropperApi {
  open: () => Promise<{ sRGBHex: string }>
}
declare global {
  interface Window {
    EyeDropper?: new () => EyeDropperApi
  }
}

const NAME_TOKENS = [
  { token: '{name}', label: 'Original name' },
  { token: '{w}', label: 'Width' },
  { token: '{h}', label: 'Height' },
  { token: '{format}', label: 'Format' },
  { token: '{n}', label: 'Number' },
]

/** 3 x 3 grid for picking a corner, edge or the centre */
function AnchorPicker({
  label,
  value,
  onChange,
}: {
  label: string
  value: Anchor
  onChange: (a: Anchor) => void
}) {
  const id = useId()
  return (
    <div>
      <span className="mb-1 block text-sm font-medium" id={id}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="grid w-24 grid-cols-3 gap-1">
        {ANCHORS.map((a) => (
          <label
            key={a}
            title={a.replace('-', ' ')}
            className={[
              'flex aspect-square cursor-pointer items-center justify-center rounded border',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-600',
              value === a
                ? 'border-blue-600 bg-blue-600'
                : 'border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800',
            ].join(' ')}
          >
            <input
              type="radio"
              className="sr-only"
              name={id}
              aria-label={a.replace('-', ' ')}
              checked={value === a}
              onChange={() => onChange(a)}
            />
            <span className={`size-1.5 rounded-full ${value === a ? 'bg-white' : 'bg-zinc-400'}`} />
          </label>
        ))}
      </div>
    </div>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  unit = '%',
  onChange,
  hint,
}: {
  label: string
  value: number
  min: number
  max: number
  unit?: string
  onChange: (v: number) => void
  hint?: string
}) {
  return (
    <Field label={`${label}: ${value}${unit}`} hint={hint}>
      {(id) => (
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full accent-blue-600"
        />
      )}
    </Field>
  )
}

export function AdvancedOptions({ options, onChange, inputKinds }: Props) {
  const adv = options.advanced
  const nameRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof Adv>(key: K, value: Adv[K]) =>
    onChange({ ...options, advanced: { ...adv, [key]: value } })
  const reset = (keys: (keyof Adv)[]) =>
    onChange({
      ...options,
      advanced: { ...adv, ...Object.fromEntries(keys.map((k) => [k, DEFAULT_IMAGE_ADVANCED[k]])) },
    })

  const fitting = options.resize === 'fit'
  const lossyOut = options.format === 'keep' || FORMATS[options.format].lossy
  const widths = parseSizeList(adv.extraWidths)
  // Can the output hold transparency? "Same as input" keeps JPGs as JPG
  const canBeTransparent =
    options.format === 'keep'
      ? !inputKinds.every((k) => resolveFormat('keep', k, () => true) === 'jpeg')
      : FORMATS[options.format].alpha
  const eyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window

  async function pickFromScreen() {
    if (!window.EyeDropper) return
    try {
      const { sRGBHex } = await new window.EyeDropper().open()
      set('keyColor', sRGBHex)
    } catch {
      // The user pressed Escape
    }
  }

  function insertToken(token: string) {
    const el = nameRef.current
    const start = el?.selectionStart ?? adv.namePattern.length
    const end = el?.selectionEnd ?? adv.namePattern.length
    set('namePattern', adv.namePattern.slice(0, start) + token + adv.namePattern.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const resetLink = (keys: (keyof Adv)[]) => (
    <button
      type="button"
      onClick={() => reset(keys)}
      className="text-xs text-zinc-600 underline hover:text-zinc-900 sm:col-span-2 sm:justify-self-start dark:text-zinc-400 dark:hover:text-zinc-100"
    >
      Reset this section
    </button>
  )

  return (
    <div className="space-y-4">
      <Section
        title="Fit and background"
        description={
          fitting
            ? 'How the picture fills the box set under Basic.'
            : 'Fit modes apply when Basic is set to "Fit inside a box".'
        }
      >
        <div className="sm:col-span-2">
          <div
            role="radiogroup"
            aria-label="Fit mode"
            className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {FITS.map((f) => (
              <label
                key={f.id}
                className={[
                  'flex cursor-pointer flex-col rounded-md border px-3 py-2 text-sm',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-blue-600',
                  adv.fit === f.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                    : 'border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/60',
                  fitting ? '' : 'opacity-60',
                ].join(' ')}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="image-fit"
                  checked={adv.fit === f.id}
                  onChange={() => set('fit', f.id)}
                />
                <span className="font-medium">{f.label}</span>
                <span className="text-xs text-zinc-500">{f.note}</span>
              </label>
            ))}
          </div>
        </div>
        {(adv.fit === 'cover' || adv.fit === 'pad') && (
          <AnchorPicker
            label={adv.fit === 'cover' ? 'Keep this part' : 'Place picture'}
            value={adv.anchor}
            onChange={(a) => set('anchor', a)}
          />
        )}
        <div className="space-y-2">
          <Field
            label="Background colour"
            hint="Fills padding, and transparent areas when saving as JPG."
          >
            {(id) => (
              <div className="flex items-center gap-2">
                <input
                  id={id}
                  type="color"
                  value={adv.background}
                  onChange={(e) => set('background', e.target.value)}
                  className="h-8 w-12 cursor-pointer rounded border border-zinc-300 bg-transparent dark:border-zinc-700"
                />
                <span className="font-mono text-xs text-zinc-500">{adv.background}</span>
              </div>
            )}
          </Field>
          {adv.fit === 'pad' && (
            <Check
              label="Transparent padding (PNG, WebP, AVIF, ICO)"
              checked={adv.transparentPad}
              onChange={(v) => set('transparentPad', v)}
            />
          )}
          <Check
            label="Never make small images bigger"
            checked={adv.noEnlarge}
            onChange={(v) => set('noEnlarge', v)}
          />
        </div>
        {resetLink(['fit', 'anchor', 'background', 'transparentPad', 'noEnlarge'])}
      </Section>

      <Section
        title="Crop, rotate and flip"
        description="Crop is taken from each edge, before resizing."
      >
        {(['cropTop', 'cropBottom', 'cropLeft', 'cropRight'] as const).map((k) => (
          <Field key={k} label={`Crop ${k.slice(4).toLowerCase()} (%)`}>
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                max={99}
                className={inputClass}
                value={adv[k]}
                onChange={(e) => set(k, Math.max(0, Math.min(99, num(e.target.value, 0))))}
              />
            )}
          </Field>
        ))}
        <div className="sm:col-span-2">
          <span className="mb-1 block text-sm font-medium" id="image-rotate-label">
            Rotate
          </span>
          <div
            role="radiogroup"
            aria-labelledby="image-rotate-label"
            className="flex flex-wrap gap-2"
          >
            {([0, 90, 180, 270] as Rotation[]).map((r) => (
              <label
                key={r}
                className={[
                  'cursor-pointer rounded-md border px-3 py-1 text-sm',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-600',
                  adv.rotate === r
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                    : 'border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/60',
                ].join(' ')}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="image-rotate"
                  checked={adv.rotate === r}
                  onChange={() => set('rotate', r)}
                />
                {r === 0 ? 'None' : `${r}° clockwise`}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Check label="Flip left to right" checked={adv.flipH} onChange={(v) => set('flipH', v)} />
          <Check label="Flip upside down" checked={adv.flipV} onChange={(v) => set('flipV', v)} />
          <Check
            label="Ignore the camera's rotation (use the pixels as stored)"
            checked={adv.ignoreOrientation}
            onChange={(v) => set('ignoreOrientation', v)}
          />
        </div>
        {resetLink([
          'cropTop',
          'cropBottom',
          'cropLeft',
          'cropRight',
          'rotate',
          'flipH',
          'flipV',
          'ignoreOrientation',
        ])}
      </Section>

      <Section title="Adjust colours">
        <Slider
          label="Brightness"
          value={adv.brightness}
          min={0}
          max={200}
          onChange={(v) => set('brightness', v)}
        />
        <Slider
          label="Contrast"
          value={adv.contrast}
          min={0}
          max={200}
          onChange={(v) => set('contrast', v)}
        />
        <Slider
          label="Saturation"
          value={adv.saturation}
          min={0}
          max={200}
          onChange={(v) => set('saturation', v)}
        />
        <Slider
          label="Blur"
          value={adv.blur}
          min={0}
          max={40}
          unit=" px"
          onChange={(v) => set('blur', v)}
        />
        <div className="flex flex-col gap-2">
          <Check
            label="Black and white"
            checked={adv.grayscale}
            onChange={(v) => set('grayscale', v)}
          />
          <Check label="Sepia" checked={adv.sepia} onChange={(v) => set('sepia', v)} />
          <Check label="Invert colours" checked={adv.invert} onChange={(v) => set('invert', v)} />
        </div>
        <Field label="Resize quality" hint="Pixel art keeps hard edges when made bigger.">
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={adv.smoothing}
              onChange={(e) => set('smoothing', e.target.value as Smoothing)}
            >
              <option value="high">Smooth (best)</option>
              <option value="medium">Medium</option>
              <option value="low">Fast</option>
              <option value="pixelated">Pixel art (no smoothing)</option>
            </select>
          )}
        </Field>
        {resetLink([
          'brightness',
          'contrast',
          'saturation',
          'blur',
          'grayscale',
          'sepia',
          'invert',
          'smoothing',
        ])}
      </Section>

      <Section
        title="Transparency"
        description="Make a plain background see-through, or keep only the background. Works best on logos, icons, product shots and screenshots."
      >
        <div className="sm:col-span-2">
          <div
            role="radiogroup"
            aria-label="Transparency"
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {TRANSPARENCY.map((t) => (
              <label
                key={t.id}
                className={[
                  'flex cursor-pointer flex-col rounded-md border px-3 py-2 text-sm',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-blue-600',
                  adv.transparency === t.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                    : 'border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/60',
                ].join(' ')}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="image-transparency"
                  value={t.id}
                  checked={adv.transparency === t.id}
                  onChange={() => set('transparency', t.id)}
                />
                <span className="font-medium">{t.label}</span>
                <span className="text-xs text-zinc-500">{t.note}</span>
              </label>
            ))}
          </div>
        </div>
        {!canBeTransparent && (adv.transparency !== 'off' || adv.opacity < 100) && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm sm:col-span-2 dark:border-amber-800 dark:bg-amber-950/30"
          >
            <span className="flex-1">
              JPG can't be see-through, so transparency is skipped for JPG files. Save as PNG, WebP,
              AVIF or ICO instead.
            </span>
            <button
              type="button"
              className={smallButton}
              onClick={() => onChange({ ...options, format: 'png' })}
            >
              Switch to PNG
            </button>
          </div>
        )}
        {adv.transparency !== 'off' && (
          <>
            <div className="space-y-2">
              <Check
                label="Find the background colour from the edges"
                checked={adv.keyAuto}
                onChange={(v) => set('keyAuto', v)}
              />
              {!adv.keyAuto && (
                <Field label="Background colour to remove">
                  {(id) => (
                    <div className="flex items-center gap-2">
                      <input
                        id={id}
                        type="color"
                        value={adv.keyColor}
                        onChange={(e) => set('keyColor', e.target.value)}
                        className="h-8 w-12 cursor-pointer rounded border border-zinc-300 bg-transparent dark:border-zinc-700"
                      />
                      <span className="font-mono text-xs text-zinc-500">{adv.keyColor}</span>
                      {eyeDropper && (
                        <button type="button" className={smallButton} onClick={pickFromScreen}>
                          Pick from screen
                        </button>
                      )}
                    </div>
                  )}
                </Field>
              )}
            </div>
            <div className="space-y-2">
              <Check
                label="Only areas touching the edges"
                checked={adv.keyConnected}
                onChange={(v) => set('keyConnected', v)}
              />
              <p className="pl-6 text-xs text-zinc-500">
                Keeps the same colour inside the subject, like white eyes or the inside of letters.
              </p>
              {adv.transparency === 'background' && (
                <Check
                  label="Clean colour fringes on the edges"
                  checked={adv.keyCleanEdges}
                  onChange={(v) => set('keyCleanEdges', v)}
                />
              )}
            </div>
            <Slider
              label="Tolerance"
              value={adv.keyTolerance}
              min={0}
              max={60}
              onChange={(v) => set('keyTolerance', v)}
              hint="Raise it if some background is left; lower it if the subject gets holes."
            />
            <Slider
              label="Edge softness"
              value={adv.keySoftness}
              min={0}
              max={40}
              onChange={(v) => set('keySoftness', v)}
              hint="Fades the edges so they don't look jagged."
            />
          </>
        )}
        <Slider
          label="Whole-image opacity"
          value={adv.opacity}
          min={0}
          max={100}
          onChange={(v) => set('opacity', v)}
          hint="Lower it to make the entire picture see-through, for overlays."
        />
        {resetLink([
          'transparency',
          'keyAuto',
          'keyColor',
          'keyTolerance',
          'keySoftness',
          'keyConnected',
          'keyCleanEdges',
          'opacity',
        ])}
      </Section>

      <Section title="Watermark" description="Text drawn on every image.">
        <div className="sm:col-span-2">
          <Field label="Text">
            {(id) => (
              <input
                id={id}
                className={inputClass}
                value={adv.watermarkText}
                placeholder="© Your name"
                onChange={(e) => set('watermarkText', e.target.value)}
              />
            )}
          </Field>
        </div>
        {adv.watermarkText.trim() && (
          <>
            <AnchorPicker
              label="Position"
              value={adv.watermarkAnchor}
              onChange={(a) => set('watermarkAnchor', a)}
            />
            <Field label="Colour">
              {(id) => (
                <input
                  id={id}
                  type="color"
                  value={adv.watermarkColor}
                  onChange={(e) => set('watermarkColor', e.target.value)}
                  className="h-8 w-12 cursor-pointer rounded border border-zinc-300 bg-transparent dark:border-zinc-700"
                />
              )}
            </Field>
            <Slider
              label="Size"
              value={adv.watermarkSize}
              min={1}
              max={20}
              onChange={(v) => set('watermarkSize', v)}
              hint="Text height, as a share of the image's shorter side."
            />
            <Slider
              label="Opacity"
              value={adv.watermarkOpacity}
              min={5}
              max={100}
              onChange={(v) => set('watermarkOpacity', v)}
            />
            {resetLink([
              'watermarkText',
              'watermarkAnchor',
              'watermarkColor',
              'watermarkSize',
              'watermarkOpacity',
            ])}
          </>
        )}
      </Section>

      <Section title="Output">
        <div className="sm:col-span-2">
          <Field
            label="File name"
            hint="The extension is added for you. Names that clash get (2), (3)…"
          >
            {(id) => (
              <input
                id={id}
                ref={nameRef}
                className={`${inputClass} font-mono`}
                value={adv.namePattern}
                spellCheck={false}
                onChange={(e) => set('namePattern', e.target.value)}
              />
            )}
          </Field>
          <div className="mt-2 flex flex-wrap gap-2" aria-label="Insert a token">
            {NAME_TOKENS.map((t) => (
              <button
                key={t.token}
                type="button"
                onClick={() => insertToken(t.token)}
                className="rounded border border-zinc-300 px-2 py-0.5 font-mono text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                title={`Insert ${t.label.toLowerCase()}`}
              >
                {t.token}
              </button>
            ))}
          </div>
        </div>
        <Field
          label="Several widths (px)"
          hint={
            widths.length
              ? `Each image is saved ${widths.length} ${widths.length === 1 ? 'time' : 'times'}: ${widths.join(', ')} px wide. This replaces the size under Basic.`
              : 'For example 480, 960, 1920, for responsive websites. Leave empty for one file each.'
          }
        >
          {(id) => (
            <input
              id={id}
              className={inputClass}
              value={adv.extraWidths}
              placeholder="480, 960, 1920"
              disabled={options.format === 'ico'}
              onChange={(e) => set('extraWidths', e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Target file size (KB)"
          hint={
            lossyOut
              ? 'Finds the best quality that fits. 0 turns it off. Works for JPG, WebP and AVIF.'
              : "PNG and ICO don't have a quality setting, so this doesn't apply."
          }
        >
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              className={inputClass}
              value={adv.targetKB}
              disabled={!lossyOut}
              onChange={(e) => set('targetKB', Math.max(0, num(e.target.value, 0)))}
            />
          )}
        </Field>
        {options.format === 'ico' && (
          <Field label="Icon sizes (px)" hint="Up to 256. Windows uses 16, 32, 48 and 256.">
            {(id) => (
              <input
                id={id}
                className={inputClass}
                value={adv.icoSizes}
                onChange={(e) => set('icoSizes', e.target.value)}
              />
            )}
          </Field>
        )}
        <div className="sm:col-span-2">
          <Check
            label="Keep the original file if the converted one comes out bigger (same format only)"
            checked={adv.skipIfLarger}
            onChange={(v) => set('skipIfLarger', v)}
          />
          <p className="mt-1 pl-6 text-xs text-zinc-500">
            Handy when shrinking a folder of JPGs. A kept original still has its photo details.
          </p>
        </div>
        {resetLink(['namePattern', 'extraWidths', 'targetKB', 'icoSizes', 'skipIfLarger'])}
      </Section>

      <PresetsPanel
        store={imagePresets}
        options={options}
        onLoad={onChange}
        description="Presets save every setting, basic and advanced, in this browser."
      />
      <button
        type="button"
        className={smallButton}
        onClick={() => onChange({ ...options, advanced: DEFAULT_IMAGE_ADVANCED })}
      >
        Reset all advanced settings
      </button>
    </div>
  )
}
