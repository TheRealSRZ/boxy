import { ArrowDownRight, ArrowUpRight, Copy, FileAudio, Mic, Space } from 'lucide-react'
import { useRef, useState } from 'react'
import { Choices } from '../../../components/Controls'
import { Check, Field, Section } from '../../../components/Form'
import { NumberInput } from '../../../components/NumberInput'
import { secondaryButton } from '../../../lib/formStyles'
import { AUDIO_ACCEPT } from '../accept'
import { clipLength, type Clip } from '../lib/clip'
import { openAudio } from '../lib/decode'
import { duplicateSpan, insertClip, insertSilence } from '../lib/edits'
import { fade, type FadeCurve } from '../lib/effects'
import { canRecord } from '../lib/record'
import { formatTime } from '../lib/timecode'
import { ActsOn, BusyLine } from './common'
import { busyReason, NEED_SELECTION } from './text'
import { CleanupSections } from './CleanupSections'
import { ExportExtras } from './ExportExtras'
import { MarkersList } from './MarkersList'
import { RecordPanel } from './RecordPanel'
import { ActionButton } from './Tip'
import { ToneSections } from './ToneSections'
import type { PanelProps } from './types'

/** Everything beyond trim, fades and volume */
export function AdvancedPanel(p: PanelProps) {
  return (
    <>
      <EditSection {...p} />
      <FadeShapeSection {...p} />
      <ToneSections {...p} />
      <CleanupSections {...p} />
      <MarkersList {...p} />
      <OptionsSection {...p} />
      <ExportExtras {...p} />
    </>
  )
}

function EditSection({ editor, fx, setFx }: PanelProps) {
  const { clip, selection, cursor } = editor.state
  const busy = busyReason(editor)
  const fileInput = useRef<HTMLInputElement>(null)
  const [recording, setRecording] = useState(false)
  const at = formatTime(cursor / clip.sampleRate)

  /** Put another clip in at the cursor, matched to this clip's rate and channels */
  function insertAtCursor(
    label: string,
    load: (
      signal: AbortSignal,
      progress: (f: number | null, note?: string) => void,
    ) => Promise<Clip>,
  ) {
    void editor.applyEdit('insert', label, async (s, rc) => {
      const other = await editor.fitClip(await load(rc.signal, rc.progress))
      const len = clipLength(other)
      return {
        edit: insertClip(s.clip, s.cursor, other),
        selection: { start: s.cursor, end: s.cursor + len },
        cursor: s.cursor,
      }
    })
  }

  return (
    <Section
      title="Edit"
      description={
        <>
          Inserts go at the cursor: <span className="font-medium text-ink-2">{at}</span>. Click the
          waveform to move it.
        </>
      }
      help="Inserted sound is changed to this clip's sample rate and channels. Cut, Copy and Paste are in the toolbar above the waveform."
    >
      <Field label="Silence length (seconds)">
        {(id) => (
          <NumberInput
            id={id}
            name="Silence length"
            fallback={1}
            min={0.01}
            max={600}
            step={0.5}
            value={fx.insertSeconds}
            onChange={(v) => setFx('insertSeconds', v)}
          />
        )}
      </Field>
      <div className="flex items-end">
        <ActionButton
          icon={Space}
          label="Insert silence at cursor"
          disabledReason={busy}
          className={secondaryButton}
          onClick={() =>
            void editor.applyEdit('insert', 'Insert silence', (s) => {
              const len = Math.round(fx.insertSeconds * s.clip.sampleRate)
              return {
                edit: insertSilence(s.clip, s.cursor, fx.insertSeconds),
                selection: { start: s.cursor, end: s.cursor + len },
                cursor: s.cursor,
              }
            })
          }
        />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <ActionButton
          icon={Copy}
          label="Duplicate selection"
          tip="Put a copy of the selection straight after it"
          disabledReason={busy ?? (selection ? null : NEED_SELECTION)}
          className={secondaryButton}
          onClick={() =>
            void editor.applyEdit('insert', 'Duplicate selection', (s) => {
              const sel = s.selection!
              const len = sel.end - sel.start
              return {
                edit: duplicateSpan(s.clip, sel),
                selection: { start: sel.end, end: sel.end + len },
                cursor: sel.end,
              }
            })
          }
        />
        <ActionButton
          icon={FileAudio}
          label="Insert a file at cursor"
          tip="Add another sound file, or a video's sound, at the cursor"
          disabledReason={busy}
          className={secondaryButton}
          onClick={() => fileInput.current?.click()}
        />
        {canRecord() && (
          <ActionButton
            icon={Mic}
            label="Record at cursor"
            tip="Record from the microphone and put it in at the cursor"
            disabledReason={busy ?? (recording ? 'Recording now.' : null)}
            className={secondaryButton}
            onClick={() => setRecording(true)}
          />
        )}
        <input
          ref={fileInput}
          type="file"
          accept={AUDIO_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            insertAtCursor('Insert file', async (signal, progress) => {
              const opened = await openAudio(
                file,
                (op) =>
                  progress(
                    op.fraction,
                    op.step === 'download'
                      ? 'Downloading the converter for this format (one time)…'
                      : `Reading ${file.name}…`,
                  ),
                signal,
              )
              return opened.clip
            })
          }}
        />
      </div>
      {recording && (
        <div className="sm:col-span-2">
          <RecordPanel
            title="Recording to insert at the cursor"
            useLabel="Stop and insert"
            onCancel={() => setRecording(false)}
            onDone={(rec) => {
              setRecording(false)
              insertAtCursor('Insert recording', async () => rec)
            }}
          />
        </div>
      )}
      <BusyLine editor={editor} keys={['insert']} />
    </Section>
  )
}

const CURVES: { id: FadeCurve; label: string; note: string }[] = [
  { id: 'linear', label: 'Straight', note: 'Even all the way' },
  { id: 'exponential', label: 'Natural', note: 'Sounds even to the ear' },
  { id: 'logarithmic', label: 'Quick', note: 'Changes fast, then settles' },
  { id: 's-curve', label: 'Smooth', note: 'Gentle at both ends' },
]

function FadeShapeSection({ editor, options, setOption }: PanelProps) {
  const { clip, selection } = editor.state
  const busy = busyReason(editor)
  const curve = options.curve
  const name = CURVES.find((c) => c.id === curve)?.label.toLowerCase() ?? ''
  return (
    <Section
      title="Fade shape"
      description={<ActsOn clip={clip} selection={selection} />}
      help="Used by every fade, including Fades on the Basic tab. Natural sounds the most even to most people; Straight drops off sooner near the end."
    >
      <Choices
        label="Fade shape"
        name="ae-fade-curve"
        value={curve}
        onChange={(v) => setOption('curve', v)}
        columns="grid-cols-2 sm:grid-cols-4"
        choices={CURVES}
      />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <ActionButton
          icon={ArrowUpRight}
          label={selection ? 'Fade selection in' : 'Fade whole clip in'}
          tip={`Rise from silence across the ${selection ? 'selection' : 'whole clip'}, ${name}`}
          disabledReason={busy}
          className={secondaryButton}
          onClick={() =>
            void editor.applyFx('fade-shape', 'Fade in', (c, span) => fade(c, span, 'in', curve))
          }
        />
        <ActionButton
          icon={ArrowDownRight}
          label={selection ? 'Fade selection out' : 'Fade whole clip out'}
          tip={`Sink to silence across the ${selection ? 'selection' : 'whole clip'}, ${name}`}
          disabledReason={busy}
          className={secondaryButton}
          onClick={() =>
            void editor.applyFx('fade-shape', 'Fade out', (c, span) => fade(c, span, 'out', curve))
          }
        />
      </div>
      <BusyLine editor={editor} keys={['fade-shape']} />
    </Section>
  )
}

function OptionsSection({ options, setOption }: PanelProps) {
  return (
    <Section title="Editing options">
      <div className="space-y-2 sm:col-span-2">
        <div>
          <Check
            label="Snap to zero crossings"
            checked={options.snapToZero}
            onChange={(v) => setOption('snapToZero', v)}
            help="Moves selection edges and the cursor to the nearest point where the wave crosses the middle line, so cuts don't click."
          />
        </div>
        <div>
          <Check
            label="Crossfade cuts"
            checked={options.crossfade}
            onChange={(v) => setOption('crossfade', v)}
            help="Blends the two sides of a cut over 10 milliseconds, so there's no click where they meet. Turn off for sample-exact cuts."
          />
        </div>
      </div>
    </Section>
  )
}
