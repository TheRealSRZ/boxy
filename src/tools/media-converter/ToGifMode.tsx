import { Choices } from '../../components/Controls'
import { Field, Section } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { ConvertPanel, type ModeSpec } from './ConvertPanel'
import { SelectField, TimeField } from './fields'
import { SPEEDS } from './lib/speeds'
import {
  checkToGif,
  countToGifAdvanced,
  DEFAULT_TO_GIF,
  LONG_GIF,
  planToGif,
  type ToGifOptions,
} from './lib/gif'
import { parseTime } from './lib/time'
import { toGifPresets } from './presets'
import { VIDEO_ACCEPT } from './VideoMode'

const spec: ModeSpec<ToGifOptions> = {
  id: 'av-to-gif',
  accept: VIDEO_ACCEPT,
  hint: 'MP4, MOV, WebM, MKV and most other videos',
  kind: 'video',
  noun: ['video', 'videos'],
  defaults: DEFAULT_TO_GIF,
  presets: toGifPresets,
  countAdvanced: countToGifAdvanced,
  check: checkToGif,
  plan: (o, info) => planToGif(o, info),
  action: (o, n) => {
    const what = o.format === 'gif' ? 'GIF' : 'animated WebP'
    return n === 1 ? `Make ${what}` : `Make ${n} ${o.format === 'gif' ? 'GIFs' : 'WebPs'}`
  },
  zipName: 'boxy-gifs.zip',
  settingsHelp:
    'Basic picks the part of the video, the width and the smoothness. Advanced sets colours, looping, speed, and plays it backwards or back and forth.',
  listHelp:
    'Each video becomes its own animation, named after it. GIFs have no sound. Short clips work best: every second adds to the file size.',
  warn: (o, preview) => {
    const len = parseTime(o.length)
    const start = parseTime(o.start)
    if (!preview.duration || !len.ok || !start.ok) return null
    const seconds = len.seconds ?? preview.duration - (start.seconds ?? 0)
    return seconds > LONG_GIF
      ? `That's ${Math.round(seconds)} seconds of animation, so the file will be big. Set a length to keep a shorter part.`
      : null
  },
  basic: (o, set) => (
    <>
      <Section title="Format">
        <Choices
          label="Make"
          name="av-to-gif-format"
          value={o.format}
          onChange={(v) => set('format', v)}
          columns="grid-cols-1 sm:grid-cols-2"
          help="GIF works in every app and chat, but holds only 256 colours. Animated WebP has full colour and is usually several times smaller; most browsers and many apps show it."
          choices={[
            { id: 'gif', label: 'GIF', note: 'Works everywhere' },
            { id: 'webp', label: 'Animated WebP', note: 'Full colour, much smaller' },
          ]}
        />
      </Section>
      <Section title="Part of the video" description="Leave empty to use the whole video.">
        <TimeField
          label="Start"
          value={o.start}
          onChange={(v) => set('start', v)}
          placeholder="0:00"
          help="Seconds (90) or minutes:seconds (1:30). Decimals work too, like 12.5."
        />
        <TimeField
          label="Length (seconds)"
          value={o.length}
          onChange={(v) => set('length', v)}
          placeholder="To the end"
          help="How long the animation is. 2 to 6 seconds suits most reactions and loops."
        />
      </Section>
      <Section title="Size and smoothness">
        <Choices
          label="Width"
          name="av-to-gif-width"
          value={o.width}
          onChange={(v) => set('width', v)}
          columns="grid-cols-3 sm:grid-cols-5"
          help="Narrower animations are much smaller files. 480 pixels suits chats; smaller videos keep their size."
          choices={[
            { id: 320, label: '320 px' },
            { id: 480, label: '480 px' },
            { id: 640, label: '640 px' },
            { id: 800, label: '800 px' },
            { id: 0, label: 'Original' },
          ]}
        />
        <Choices
          label="Frames per second"
          name="av-to-gif-fps"
          value={o.fps}
          onChange={(v) => set('fps', v)}
          columns="grid-cols-2 sm:grid-cols-4"
          help="More frames look smoother but make bigger files. 15 is a good middle."
          choices={[
            { id: 10, label: '10', note: 'Smallest' },
            { id: 15, label: '15', note: 'Balanced' },
            { id: 20, label: '20', note: 'Smooth' },
            { id: 25, label: '25', note: 'Smoothest' },
          ]}
        />
      </Section>
    </>
  ),
  advanced: (o, set) => (
    <>
      <Section title={o.format === 'gif' ? 'Colours' : 'Quality'}>
        {o.format === 'gif' ? (
          <>
            <Field
              label="Number of colours"
              help="GIFs hold up to 256 colours. Fewer colours make smaller files; cartoons and screen recordings look fine with 64."
            >
              {(id) => (
                <NumberInput
                  id={id}
                  name="Number of colours"
                  fallback={256}
                  min={2}
                  max={256}
                  value={o.colors}
                  onChange={(v) => set('colors', Math.round(v))}
                />
              )}
            </Field>
            <SelectField
              label="Dithering"
              value={o.dither}
              onChange={(v) => set('dither', v)}
              choices={[
                { id: 'smooth', label: 'Smooth (best for video)' },
                { id: 'pattern', label: 'Pattern (smaller file)' },
                { id: 'none', label: 'None (flat colours)' },
              ]}
              help="Dithering mixes dots of the colours a GIF has to fake the ones it doesn't, which hides banding in skies and skin. None suits cartoons and screen recordings."
            />
          </>
        ) : (
          <Field
            label="WebP quality"
            help="From 1 to 100. 75 looks close to the video at a small size; above 90 grows the file quickly."
          >
            {(id) => (
              <NumberInput
                id={id}
                name="WebP quality"
                fallback={75}
                min={1}
                max={100}
                value={o.webpQuality}
                onChange={(v) => set('webpQuality', Math.round(v))}
              />
            )}
          </Field>
        )}
      </Section>
      <Section title="Playback">
        <SelectField
          label="Loop"
          value={o.loop}
          onChange={(v) => set('loop', v)}
          choices={[
            { id: 'forever', label: 'Forever' },
            { id: 'once', label: 'Play once' },
            { id: 'count', label: 'A set number of times' },
          ]}
        />
        {o.loop === 'count' && (
          <Field label="Times to play">
            {(id) => (
              <NumberInput
                id={id}
                name="Times to play"
                fallback={3}
                min={2}
                max={100}
                value={o.loopCount}
                onChange={(v) => set('loopCount', Math.round(v))}
              />
            )}
          </Field>
        )}
        <SelectField
          label="Speed"
          value={o.speed}
          onChange={(v) => set('speed', v)}
          choices={SPEEDS}
          help="Faster animations are also shorter, so smaller."
        />
        <SelectField
          label="Direction"
          value={o.direction}
          onChange={(v) => set('direction', v)}
          choices={[
            { id: 'forward', label: 'Forwards' },
            { id: 'reverse', label: 'Backwards' },
            { id: 'boomerang', label: 'Back and forth (boomerang)' },
          ]}
          help="Back and forth plays the clip, then plays it backwards, so it loops without a jump. It doubles the length."
        />
      </Section>
    </>
  ),
}

export function ToGifMode() {
  return <ConvertPanel spec={spec} />
}
