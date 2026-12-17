import { Choices } from '../../components/Controls'
import { Check, Field, Section } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { colourInput } from '../../lib/formStyles'
import { ConvertPanel, type ModeSpec } from './ConvertPanel'
import { SelectField } from './fields'
import { SPEEDS } from './lib/speeds'
import { countFromGifAdvanced, DEFAULT_FROM_GIF, planFromGif, type FromGifOptions } from './lib/gif'
import { fromGifPresets } from './presets'

const spec: ModeSpec<FromGifOptions> = {
  id: 'av-from-gif',
  accept: 'image/gif,.gif',
  hint: 'Animated GIFs',
  kind: 'image',
  noun: ['GIF', 'GIFs'],
  defaults: DEFAULT_FROM_GIF,
  presets: fromGifPresets,
  countAdvanced: countFromGifAdvanced,
  check: () => null,
  plan: planFromGif,
  action: (o, n) => {
    const to = o.format === 'mp4' ? 'MP4' : 'WebM'
    return n === 1 ? `Convert to ${to}` : `Convert ${n} GIFs to ${to}`
  },
  zipName: 'boxy-gif-videos.zip',
  settingsHelp:
    'Basic picks the format and quality. Advanced repeats the animation, fills see-through parts, resizes and changes the speed.',
  listHelp:
    'Each GIF becomes its own video, named after it. Videos are often ten times smaller than the GIF and play smoothly in any app.',
  basic: (o, set) => (
    <>
      <Section title="Format">
        <Choices
          label="Convert to"
          name="av-from-gif-format"
          value={o.format}
          onChange={(v) => set('format', v)}
          columns="grid-cols-1 sm:grid-cols-2"
          help="MP4 plays everywhere, including WhatsApp, Instagram and PowerPoint. WebM is for websites and can keep see-through parts."
          choices={[
            { id: 'mp4', label: 'MP4', note: 'Plays everywhere' },
            { id: 'webm', label: 'WebM', note: 'For websites' },
          ]}
        />
      </Section>
      <Section title="Quality">
        <Choices
          label="Quality"
          name="av-from-gif-quality"
          value={o.quality}
          onChange={(v) => set('quality', v)}
          columns="grid-cols-1 sm:grid-cols-3"
          choices={[
            { id: 'high', label: 'High', note: 'Looks like the GIF' },
            { id: 'balanced', label: 'Balanced', note: 'Smaller' },
            { id: 'small', label: 'Smallest', note: 'For chat apps' },
          ]}
        />
      </Section>
    </>
  ),
  advanced: (o, set) => (
    <>
      <Section title="Playback">
        <Field
          label="Times to play"
          help="Videos don't loop by themselves in most apps, so repeat a short GIF to make the video longer."
        >
          {(id) => (
            <NumberInput
              id={id}
              name="Times to play"
              fallback={1}
              min={1}
              max={50}
              value={o.plays}
              onChange={(v) => set('plays', Math.round(v))}
            />
          )}
        </Field>
        <SelectField
          label="Speed"
          value={o.speed}
          onChange={(v) => set('speed', v)}
          choices={SPEEDS}
        />
      </Section>
      <Section title="Size and background">
        <SelectField
          label="Width"
          value={o.width}
          onChange={(v) => set('width', v)}
          choices={[
            { id: 0, label: 'Same as the GIF' },
            { id: 480, label: '480 px' },
            { id: 720, label: '720 px' },
            { id: 1080, label: '1080 px' },
          ]}
          help="Smaller GIFs keep their size: nothing is made bigger."
        />
        <Field
          label="Background"
          help="Videos can't be see-through, so see-through parts of the GIF are filled with this colour."
        >
          {(id) => (
            <div className="flex items-center gap-3">
              <input
                id={id}
                type="color"
                value={o.background}
                disabled={o.format === 'webm' && o.keepTransparency}
                onChange={(e) => set('background', e.target.value)}
                className={colourInput}
              />
              <span className="font-mono text-sm text-ink-2">{o.background}</span>
            </div>
          )}
        </Field>
        {o.format === 'webm' && (
          <div className="sm:col-span-2">
            <Check
              label="Keep see-through parts"
              checked={o.keepTransparency}
              onChange={(v) => set('keepTransparency', v)}
              help="WebM can be see-through, which Chrome, Edge and Firefox show. Safari and most apps show black instead."
            />
          </div>
        )}
      </Section>
    </>
  ),
}

export function FromGifMode() {
  return <ConvertPanel spec={spec} />
}
