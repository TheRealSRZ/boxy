import { Pipette, RotateCcw } from 'lucide-react'
import { useId, useRef, type ReactNode } from 'react'
import { Check, Field, Section } from '../../components/Form'
import { HelpTip } from '../../components/HelpTip'
import { NumberInput } from '../../components/NumberInput'
import { PresetsPanel } from '../../components/PresetsPanel'
import { useToast } from '../../components/toastContext'
import {
  chipButton,
  choiceClass,
  colourInput,
  inputClass,
  smallButton,
  textButton,
} from '../../lib/formStyles'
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
  help,
}: {
  label: string
  value: Anchor
  onChange: (a: Anchor) => void
  help?: ReactNode
}) {
  const id = useId()
  return (
    <div>
      <div className="mb-1.5 flex min-h-6 items-center gap-1">
        <span className="text-sm font-medium" id={id}>
          {label}
        </span>
        {help && <HelpTip label={`More about ${label}`}>{help}</HelpTip>}
      </div>
      <div role="radiogroup" aria-labelledby={id} className="grid w-30 grid-cols-3 gap-1">
        {ANCHORS.map((a) => (
          <label
            key={a}
            title={a.replace('-', ' ')}
            className={[
              'flex aspect-square cursor-pointer items-center justify-center rounded-md border',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-accent',
              value === a
                ? 'border-accent bg-accent'
                : 'border-line bg-surface hover:border-input hover:bg-hover',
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
            <span
              className={`rounded-full ${value === a ? 'size-2 bg-on-accent' : 'size-1.5 bg-ink-3'}`}
            />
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
  help,
}: {
  label: string
  value: number
  min: number
  max: number
  unit?: string
  onChange: (v: number) => void
  hint?: string
  help?: ReactNode
}) {
  return (
    <Field label={`${label}: ${value}${unit}`} hint={hint} help={help}>
      {(id) => (
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-6 w-full cursor-pointer accent-accent"
        />
      )}
    </Field>
  )
}

export function AdvancedOptions({ options, onChange, inputKinds }: Props) {
  const adv = options.advanced
  const nameRef = useRef<HTMLInputElement>(null)
  const notify = useToast()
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
    } catch (e) {
      // AbortError means the person pressed Escape, which needs no message
      if (e instanceof Error && e.name !== 'AbortError')
        notify({
          kind: 'error',
          title: "Couldn't pick a colour from the screen",
          detail: 'Choose the colour with the swatch instead.',
        })
    }
  }

  /** Warn about entries in a list of sizes that will be ignored */
  function checkSizeList(name: string, text: string, max: number) {
    const bad = text
      .split(/[\s,;]+/)
      .filter(Boolean)
      .filter((x) => {
        const n = Math.round(Number(x))
        return !Number.isFinite(n) || n <= 0 || n > max
      })
    if (bad.length > 0)
      notify({
        kind: 'warning',
        id: `sizes-${name}`,
        title: `Some ${name} will be ignored`,
        detail: `${bad.slice(0, 5).join(', ')} ${bad.length === 1 ? "isn't" : "aren't"} a size from 1 to ${max} px. Separate sizes with commas, like 480, 960, 1920.`,
      })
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
      className={`${textButton} -ml-1.5 sm:col-span-2 sm:justify-self-start`}
    >
      <RotateCcw aria-hidden="true" className="size-4" />
      Reset this section
    </button>
  )

  return (
    <div className="space-y-4">
      <Section
        title="Fit and background"
        help="Fit modes only matter when a box is set: choose Fit inside a box under Basic, then pick how the picture fills it here. Fill and crop is good for thumbnails that must all be the same size."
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
                className={choiceClass(adv.fit === f.id, fitting ? '' : 'opacity-60')}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="image-fit"
                  checked={adv.fit === f.id}
                  onChange={() => set('fit', f.id)}
                />
                <span className="font-semibold">{f.label}</span>
                <span className="text-xs text-ink-2">{f.note}</span>
              </label>
            ))}
          </div>
        </div>
        {(adv.fit === 'cover' || adv.fit === 'pad') && (
          <AnchorPicker
            label={adv.fit === 'cover' ? 'Keep this part' : 'Place picture'}
            help={
              adv.fit === 'cover'
                ? 'The part of the picture that stays when the edges are trimmed. Pick the top for portraits so heads are never cut off.'
                : 'Where the picture sits inside the box. The rest is filled with the background colour.'
            }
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
                  className={colourInput}
                />
                <span className="font-mono text-sm text-ink-2">{adv.background}</span>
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
            help="Enlarging can't add detail, so pictures just get blurry and the file gets bigger. Turn this off only if every file must be exactly the size you set."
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
              <NumberInput
                id={id}
                name={`Crop ${k.slice(4).toLowerCase()}`}
                fallback={0}
                min={0}
                max={99}
                value={adv[k]}
                onChange={(v) => set(k, v)}
              />
            )}
          </Field>
        ))}
        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-sm font-medium" id="image-rotate-label">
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
                className={choiceClass(adv.rotate === r, 'min-h-10 justify-center px-4 py-1.5')}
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
            help="Phones often save photos sideways and add a note saying which way is up. Boxy follows that note. Turn this on if a photo that already looks right comes out rotated."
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
        <Field
          label="Resize quality"
          hint="Pixel art keeps hard edges when made bigger."
          help="Smooth gives the best result for photos. Fast is only worth it for very large batches on a slow device."
        >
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
        help="This removes one plain colour, like a white or green backdrop. It can't cut a person out of a busy photo. Only PNG, WebP, AVIF and ICO can save see-through areas."
        description="Make a plain background see-through, or keep only the background. Works best on logos, icons, product shots and screenshots."
      >
        <div className="sm:col-span-2">
          <div
            role="radiogroup"
            aria-label="Transparency"
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {TRANSPARENCY.map((t) => (
              <label key={t.id} className={choiceClass(adv.transparency === t.id)}>
                <input
                  type="radio"
                  className="sr-only"
                  name="image-transparency"
                  value={t.id}
                  checked={adv.transparency === t.id}
                  onChange={() => set('transparency', t.id)}
                />
                <span className="font-semibold">{t.label}</span>
                <span className="text-xs text-ink-2">{t.note}</span>
              </label>
            ))}
          </div>
        </div>
        {!canBeTransparent && (adv.transparency !== 'off' || adv.opacity < 100) && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2.5 text-sm sm:col-span-2"
          >
            <span className="min-w-48 flex-1 text-ink">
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
                help="Boxy looks at the pixels around the border and takes the most common colour. Turn it off to choose the colour yourself if the picture touches the edges."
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
                        className={colourInput}
                      />
                      <span className="font-mono text-sm text-ink-2">{adv.keyColor}</span>
                      {eyeDropper && (
                        <button type="button" className={smallButton} onClick={pickFromScreen}>
                          <Pipette aria-hidden="true" className="size-4" />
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
              <p className="pl-6.5 text-xs text-ink-3">
                Keeps the same colour inside the subject, like white eyes or the inside of letters.
              </p>
              {adv.transparency === 'background' && (
                <Check
                  label="Clean colour fringes on the edges"
                  checked={adv.keyCleanEdges}
                  onChange={(v) => set('keyCleanEdges', v)}
                  help="Edges often keep a thin halo of the old background, which shows on dark or coloured pages. This pulls that colour out of the edge pixels."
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
              help="How different a colour can be from the background and still be removed. Shadows and JPG noise need a higher value than a clean digital background."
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
          <Field
            label="Text"
            help="Leave it empty for no watermark. The text scales with each picture, so it looks the same on small and large files."
          >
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
                  className={colourInput}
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
            help="Mix text with tokens. {name}-{w}w gives photo-960w.webp for a 960 px wide copy, which suits responsive websites."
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
          <div
            className="mt-3 flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Insert a token"
          >
            <span className="text-sm text-ink-3">Insert:</span>
            {NAME_TOKENS.map((t) => (
              <button
                key={t.token}
                type="button"
                onClick={() => insertToken(t.token)}
                className={chipButton}
                aria-label={`Insert ${t.label.toLowerCase()} ${t.token}`}
                title={`Insert ${t.label.toLowerCase()}`}
              >
                {t.token}
              </button>
            ))}
          </div>
        </div>
        <Field
          label="Several widths (px)"
          help="Websites can send small phones a small file and big screens a large one. Add {w} to the file name so each copy is easy to tell apart."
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
              onBlur={(e) => checkSizeList('widths', e.target.value, 20000)}
            />
          )}
        </Field>
        <Field
          label="Target file size (KB)"
          help="Handy for upload forms with a size limit. Boxy tries quality levels until the file fits. If even the lowest quality is too big, make the picture smaller under Basic."
          hint={
            lossyOut
              ? 'Finds the best quality that fits. 0 turns it off. Works for JPG, WebP and AVIF.'
              : "PNG and ICO don't have a quality setting, so this doesn't apply."
          }
        >
          {(id) => (
            <NumberInput
              id={id}
              name="Target file size"
              fallback={0}
              min={0}
              value={adv.targetKB}
              disabled={!lossyOut}
              onChange={(v) => set('targetKB', v)}
            />
          )}
        </Field>
        {options.format === 'ico' && (
          <Field
            label="Icon sizes (px)"
            hint="Up to 256. Windows uses 16, 32, 48 and 256."
            help="One .ico file holds every size, and the system picks the best one for each place: 16 px in tabs and lists, 256 px for large desktop icons."
          >
            {(id) => (
              <input
                id={id}
                className={inputClass}
                value={adv.icoSizes}
                onChange={(e) => set('icoSizes', e.target.value)}
                onBlur={(e) => checkSizeList('icon sizes', e.target.value, 256)}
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
          <p className="mt-1 pl-6.5 text-xs text-ink-3">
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
        <RotateCcw aria-hidden="true" className="size-4" />
        Reset all advanced settings
      </button>
    </div>
  )
}
