import { Choices } from '../../components/Controls'
import { Check, Field, Section } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { ConvertPanel, type ModeSpec } from './ConvertPanel'
import { SelectField, TimeField } from './fields'
import { SPEEDS } from './lib/speeds'
import {
  checkAudio,
  countAudioAdvanced,
  DEFAULT_AUDIO,
  LOSSLESS,
  planAudio,
  type AudioFormat,
  type AudioOptions,
} from './lib/audio'
import { audioPresets } from './presets'
import { VIDEO_ACCEPT } from './VideoMode'

const FORMAT_LABEL: Record<AudioFormat, string> = {
  mp3: 'MP3',
  m4a: 'M4A',
  wav: 'WAV',
  flac: 'FLAC',
  ogg: 'OGG',
  opus: 'Opus',
}

const spec: ModeSpec<AudioOptions> = {
  id: 'av-audio',
  accept: `audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.wma,.aif,.aiff,.amr,.ac3,${VIDEO_ACCEPT}`,
  hint: 'MP3, WAV, M4A, FLAC, OGG and more, or a video to take its sound',
  kind: 'audio',
  noun: ['file', 'files'],
  defaults: DEFAULT_AUDIO,
  presets: audioPresets,
  countAdvanced: countAudioAdvanced,
  check: checkAudio,
  plan: (o, info) => planAudio(o, info),
  action: (o, n) =>
    n === 1
      ? `Convert to ${FORMAT_LABEL[o.format]}`
      : `Convert ${n} files to ${FORMAT_LABEL[o.format]}`,
  zipName: 'boxy-audio.zip',
  settingsHelp:
    'Basic picks the format and quality. Advanced cuts a part out, evens out or changes the volume, adds fades, changes speed, channels and sample rate, and removes tags.',
  listHelp:
    'Each file becomes its own audio file, named after it. Videos give their sound track. Song tags and album covers are kept unless you remove them.',
  basic: (o, set) => (
    <>
      <Section title="Format">
        <Choices
          label="Convert to"
          name="av-audio-format"
          value={o.format}
          onChange={(v) => set('format', v)}
          columns="grid-cols-2 sm:grid-cols-3"
          help="MP3 plays everywhere. M4A (AAC) sounds a little better at the same size and suits Apple devices. WAV and FLAC lose nothing; FLAC is about half the size of WAV. OGG and Opus are open formats; Opus is the best at small sizes."
          choices={[
            { id: 'mp3', label: 'MP3', note: 'Plays everywhere' },
            { id: 'm4a', label: 'M4A (AAC)', note: 'For Apple devices' },
            { id: 'wav', label: 'WAV', note: 'Lossless, for editing' },
            { id: 'flac', label: 'FLAC', note: 'Lossless, smaller' },
            { id: 'ogg', label: 'OGG (Vorbis)', note: 'Open format' },
            { id: 'opus', label: 'Opus', note: 'Best when small' },
          ]}
        />
      </Section>
      <Section title="Quality">
        {LOSSLESS.includes(o.format) ? (
          <p className="text-sm text-ink-2 sm:col-span-2">
            {FORMAT_LABEL[o.format]} keeps every detail of the sound, so there's no quality to pick.
            Converting from MP3 or another small format can't add back detail it already lost.
          </p>
        ) : (
          <Choices
            label="Sound quality"
            name="av-audio-quality"
            value={o.quality}
            onChange={(v) => set('quality', v)}
            columns="grid-cols-1 sm:grid-cols-3"
            help="Higher quality means bigger files. Balanced is hard to tell from the original for most music."
            choices={[
              { id: 'high', label: 'High', note: qualityNote(o.format, 'high') },
              { id: 'balanced', label: 'Balanced', note: qualityNote(o.format, 'balanced') },
              { id: 'small', label: 'Smallest', note: qualityNote(o.format, 'small') },
            ]}
          />
        )}
      </Section>
    </>
  ),
  advanced: (o, set) => (
    <>
      <Section
        title="Cut"
        description="Keep only part of the sound. Leave empty to keep all of it."
      >
        <TimeField
          label="Start"
          value={o.start}
          onChange={(v) => set('start', v)}
          placeholder="0:00"
          help="Seconds (90) or minutes:seconds (1:30). Decimals work too, like 1:30.5."
        />
        <TimeField
          label="End"
          value={o.end}
          onChange={(v) => set('end', v)}
          placeholder="The end"
          help="The time in the original file where the part ends, not its length."
        />
      </Section>
      <Section title="Volume and fades">
        <div className="sm:col-span-2">
          <Check
            label="Even out the loudness"
            checked={o.normalize}
            onChange={(v) => set('normalize', v)}
            help="Makes quiet recordings louder and loud ones softer, to the level streaming apps use (-16 LUFS). Good for podcasts and voice notes, so every file sounds equally loud."
          />
        </div>
        <Field
          label="Volume change (dB)"
          help="Plus makes it louder, minus quieter. +6 dB is about twice as loud. Too much can make loud parts crackle."
        >
          {(id) => (
            <NumberInput
              id={id}
              name="Volume change"
              fallback={0}
              min={-30}
              max={30}
              step={1}
              value={o.volume}
              onChange={(v) => set('volume', v)}
            />
          )}
        </Field>
        <SelectField
          label="Speed"
          value={o.speed}
          onChange={(v) => set('speed', v)}
          choices={SPEEDS.filter((s) => s.id <= 2)}
          help="Plays faster or slower without making voices higher or lower."
        />
        <Field label="Fade in (seconds)">
          {(id) => (
            <NumberInput
              id={id}
              name="Fade in"
              fallback={0}
              min={0}
              max={60}
              step={0.5}
              value={o.fadeIn}
              onChange={(v) => set('fadeIn', v)}
            />
          )}
        </Field>
        <Field label="Fade out (seconds)">
          {(id) => (
            <NumberInput
              id={id}
              name="Fade out"
              fallback={0}
              min={0}
              max={60}
              step={0.5}
              value={o.fadeOut}
              onChange={(v) => set('fadeOut', v)}
            />
          )}
        </Field>
      </Section>
      <Section title="Channels and tags">
        <SelectField
          label="Channels"
          value={o.channels}
          onChange={(v) => set('channels', v)}
          choices={[
            { id: 'original', label: 'Same as original' },
            { id: 'stereo', label: 'Stereo (2)' },
            { id: 'mono', label: 'Mono (1)' },
          ]}
          help="Mono mixes left and right into one, which halves lossless files and suits voice recordings."
        />
        <SelectField
          label="Sample rate"
          value={o.sampleRate}
          onChange={(v) => set('sampleRate', v)}
          choices={[
            { id: 0, label: 'Same as original' },
            { id: 48000, label: '48 kHz (video)' },
            { id: 44100, label: '44.1 kHz (CD)' },
            { id: 22050, label: '22 kHz' },
            { id: 16000, label: '16 kHz (voice)' },
          ]}
          help="Leave it unless an app asks for a certain rate. Opus always uses 48 kHz."
        />
        <div className="sm:col-span-2">
          <Check
            label="Remove tags and album cover"
            checked={o.stripMetadata}
            onChange={(v) => set('stripMetadata', v)}
            help="Takes out the title, artist, album, cover picture and any other details stored inside the file."
          />
        </div>
      </Section>
    </>
  ),
}

function qualityNote(format: AudioFormat, q: AudioOptions['quality']): string {
  const kbps: Partial<Record<AudioFormat, Record<typeof q, string>>> = {
    mp3: { high: '320 kbps', balanced: '192 kbps', small: '128 kbps' },
    m4a: { high: '256 kbps', balanced: '192 kbps', small: '128 kbps' },
    ogg: { high: 'About 256 kbps', balanced: 'About 192 kbps', small: 'About 112 kbps' },
    opus: { high: '192 kbps', balanced: '128 kbps', small: '64 kbps' },
  }
  return kbps[format]?.[q] ?? ''
}

export function AudioMode() {
  return <ConvertPanel spec={spec} />
}
