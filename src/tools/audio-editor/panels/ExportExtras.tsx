import { Check, Field, Section } from '../../../components/Form'
import { PresetsPanel } from '../../../components/PresetsPanel'
import { inputClass } from '../../../lib/formStyles'
import { EMPTY_TAGS, type Tags } from '../lib/decode'
import { BITRATE_RANGE, LOSSY } from '../lib/exportPlan'
import { exportPresets } from '../presets'
import { SelectField } from './common'
import { NumField } from './ToneSections'
import type { PanelProps } from './types'

const TAG_FIELDS: [keyof Tags, string, string][] = [
  ['title', 'Title', ''],
  ['artist', 'Artist', ''],
  ['album', 'Album', ''],
  ['albumArtist', 'Album artist', ''],
  ['year', 'Year', 'e.g. 2026'],
  ['genre', 'Genre', 'e.g. Podcast'],
  ['track', 'Track number', 'e.g. 3'],
  ['comment', 'Comment', ''],
]

/** Export settings beyond format and quality, the song tags, and presets */
export function ExportExtras({
  exportOptions: o,
  setExport: set,
  tags,
  setTags,
  doc,
  loadExport,
}: PanelProps) {
  const lossy = LOSSY.includes(o.format)
  const lossless = o.format === 'wav' || o.format === 'flac'
  // FLAC has no 32-bit float, so a WAV's 32 is written (and shown) as 24
  const bitDepth = o.format === 'flac' && o.bitDepth === 32 ? 24 : o.bitDepth
  return (
    <>
      <Section
        title="Export settings"
        description="Used for the next export, together with the format and quality in the Export panel."
      >
        <SelectField
          label="Sample rate"
          value={o.sampleRate}
          onChange={(v) => set('sampleRate', v)}
          choices={[
            { id: 0, label: `Same as the clip (${doc.clip.sampleRate / 1000} kHz)` },
            { id: 48000, label: '48 kHz (video)' },
            { id: 44100, label: '44.1 kHz (CD)' },
            { id: 32000, label: '32 kHz' },
            { id: 22050, label: '22 kHz' },
            { id: 16000, label: '16 kHz (voice)' },
            { id: 8000, label: '8 kHz (telephone)' },
          ]}
          help="Leave it unless an app asks for a certain rate. Opus always uses 48 kHz."
        />
        <SelectField
          label="Channels"
          value={o.channels}
          onChange={(v) => set('channels', v)}
          choices={[
            { id: 'original', label: 'Same as the clip' },
            { id: 'stereo', label: 'Stereo (2)' },
            { id: 'mono', label: 'Mono (1)' },
          ]}
        />
        {lossless && (
          <SelectField
            label="Bit depth"
            value={bitDepth}
            onChange={(v) => set('bitDepth', v)}
            choices={
              o.format === 'wav'
                ? [
                    { id: 16, label: '16-bit (CD)' },
                    { id: 24, label: '24-bit (studio)' },
                    { id: 32, label: '32-bit float' },
                  ]
                : [
                    { id: 16, label: '16-bit (CD)' },
                    { id: 24, label: '24-bit (studio)' },
                  ]
            }
            help="16-bit is plenty for listening. 24-bit or 32-bit float keeps more room for more editing in another app."
          />
        )}
        {lossless && bitDepth !== 32 && (
          <div className="flex items-end pb-2">
            <Check
              label="Dither"
              checked={o.dither}
              onChange={(v) => set('dither', v)}
              help="Adds very faint noise when lowering to 16 or 24 bits, which hides the rounding in quiet fades."
            />
          </div>
        )}
        {lossy && (
          <div className="space-y-3 sm:col-span-2">
            <Check
              label="Pick the bitrate myself"
              checked={o.customBitrate}
              onChange={(v) => set('customBitrate', v)}
              help="Use this instead of the quality picked in the Export panel. Higher means better sound and bigger files."
            />
            {o.customBitrate && (
              <div className="sm:w-1/2 sm:pr-2">
                <NumField
                  label="Bitrate (kbps)"
                  name="Bitrate"
                  value={o.bitrate}
                  onChange={(v) => set('bitrate', v)}
                  min={BITRATE_RANGE[o.format]?.min ?? 32}
                  max={BITRATE_RANGE[o.format]?.max ?? 320}
                  step={16}
                  fallback={192}
                />
              </div>
            )}
          </div>
        )}
        {o.format === 'mp3' && (
          <div className="sm:col-span-2">
            <Check
              label="Variable bitrate (VBR)"
              checked={o.vbr}
              onChange={(v) => set('vbr', v)}
              help="Uses fewer bits for simple parts and more for busy ones: smaller files at the same quality. A few very old players show the wrong length."
            />
          </div>
        )}
        {doc.cover && (
          <div className="sm:col-span-2">
            <Check
              label="Keep the album cover"
              checked={o.keepCover}
              onChange={(v) => set('keepCover', v)}
              help="Puts the original file's cover picture into the new file, where the format allows (MP3, M4A, FLAC)."
            />
          </div>
        )}
      </Section>

      <Section
        title="Song tags"
        description="Saved inside the file and shown by music players. Filled in from the original file."
        help="Tags belong to this file, so presets don't save them. Leave a box empty to leave it out. WAV files only keep the basic ones."
      >
        <div className="sm:col-span-2">
          <Check
            label="Write song tags into the file"
            checked={o.writeTags}
            onChange={(v) => set('writeTags', v)}
          />
        </div>
        {o.writeTags &&
          TAG_FIELDS.map(([key, label, example]) => (
            <Field key={key} label={label}>
              {(id) => (
                <input
                  id={id}
                  className={inputClass}
                  value={tags[key]}
                  placeholder={example}
                  maxLength={key === 'comment' ? 500 : 200}
                  onChange={(e) => setTags({ ...tags, [key]: e.target.value })}
                />
              )}
            </Field>
          ))}
        {o.writeTags && (
          <div className="sm:col-span-2">
            <button
              type="button"
              className="text-sm font-medium text-accent-text underline-offset-2 hover:underline"
              onClick={() => setTags({ ...doc.tags })}
            >
              Restore the original tags
            </button>
            {' · '}
            <button
              type="button"
              className="text-sm font-medium text-accent-text underline-offset-2 hover:underline"
              onClick={() => setTags({ ...EMPTY_TAGS })}
            >
              Empty all tags
            </button>
          </div>
        )}
      </Section>

      <PresetsPanel
        store={exportPresets}
        options={o}
        onLoad={loadExport}
        description="Save the export settings (format, quality and the settings above) to use again. Song tags aren't saved."
      />
    </>
  )
}
