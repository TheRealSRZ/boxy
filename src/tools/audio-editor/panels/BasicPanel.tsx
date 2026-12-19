import { Crop, Trash2, VolumeX, Gauge } from 'lucide-react'
import { Field, Section } from '../../../components/Form'
import { NumberInput } from '../../../components/NumberInput'
import { secondaryButton } from '../../../lib/formStyles'
import { clipDuration } from '../lib/clip'
import { keepOnly, removeSpan } from '../lib/edits'
import { applyGain, fadeEnds, normalizePeak, silenceSpan } from '../lib/effects'
import { ActsOn, BusyLine, EffectActions } from './common'
import { busyReason, NEED_SELECTION } from './text'
import { ActionButton } from './Tip'
import type { PanelProps } from './types'

/** Trim, fades and volume */
export function BasicPanel(p: PanelProps) {
  const { editor, fx, setFx, options } = p
  const { clip, selection } = editor.state
  const busy = busyReason(editor)
  const needSel = busy ?? (selection ? null : NEED_SELECTION)
  const crossfadeMs = options.crossfade ? 10 : 0
  const length = selection
    ? (selection.end - selection.start) / clip.sampleRate
    : clipDuration(clip)

  const fadeLabel =
    fx.fadeIn > 0 && fx.fadeOut > 0 ? 'Fade in and out' : fx.fadeIn > 0 ? 'Fade in' : 'Fade out'
  const fadeReason =
    fx.fadeIn <= 0 && fx.fadeOut <= 0
      ? 'Set a fade in or fade out length first.'
      : fx.fadeIn + fx.fadeOut > length + 1e-6
        ? `The fades add up to more than the ${selection ? 'selection' : 'clip'} is long. Shorten them.`
        : null
  const fade = (c: Parameters<typeof fadeEnds>[0], span: Parameters<typeof fadeEnds>[1]) =>
    fadeEnds(c, span, fx.fadeIn, fx.fadeOut, options.curve)

  return (
    <>
      <Section
        title="Trim"
        description={<ActsOn clip={clip} selection={selection} />}
        help="Drag across the waveform to select a part. Keep selection removes everything else; Delete selection removes the part and closes the gap; Silence keeps the length but makes it quiet."
      >
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <ActionButton
            icon={Crop}
            label="Keep selection"
            disabledReason={needSel}
            className={secondaryButton}
            onClick={() =>
              void editor.applyEdit('trim', 'Keep selection', (s) => ({
                edit: keepOnly(s.clip, s.selection!),
                selection: null,
                cursor: 0,
              }))
            }
          />
          <ActionButton
            icon={Trash2}
            label="Delete selection"
            disabledReason={needSel}
            className={secondaryButton}
            onClick={() =>
              void editor.applyEdit('trim', 'Delete selection', (s) => ({
                edit: removeSpan(s.clip, s.selection!, crossfadeMs),
                selection: null,
                cursor: s.selection!.start,
              }))
            }
          />
          <ActionButton
            icon={VolumeX}
            label="Silence selection"
            disabledReason={needSel}
            className={secondaryButton}
            onClick={() => void editor.applyFx('trim', 'Silence selection', silenceSpan)}
          />
        </div>
        <BusyLine editor={editor} keys={['trim']} />
      </Section>

      <Section
        title="Fades"
        description={<ActsOn clip={clip} selection={selection} />}
        help="Fade in starts from silence; fade out ends in silence. With a selection, the fades go at its start and end. The fade shape is on the Advanced tab."
      >
        <Field label="Fade in (seconds)">
          {(id) => (
            <NumberInput
              id={id}
              name="Fade in"
              fallback={0}
              min={0}
              max={600}
              step={0.5}
              value={fx.fadeIn}
              onChange={(v) => setFx('fadeIn', v)}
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
              max={600}
              step={0.5}
              value={fx.fadeOut}
              onChange={(v) => setFx('fadeOut', v)}
            />
          )}
        </Field>
        <EffectActions
          editor={editor}
          busyKey="fade"
          applyLabel={`Apply ${fadeLabel.toLowerCase()}`}
          disabledReason={fadeReason}
          onPreview={() => void editor.preview('fade', fadeLabel, (slice) => fade(slice, null))}
          onApply={() => void editor.applyFx('fade', fadeLabel, fade)}
        />
      </Section>

      <Section
        title="Volume"
        description={<ActsOn clip={clip} selection={selection} />}
        help="Plus makes it louder, minus quieter: +6 dB is about twice as loud. Normalise makes the loudest point sit just under the maximum, so it's as loud as it can be without crackling."
      >
        <Field label="Volume change (dB)">
          {(id) => (
            <NumberInput
              id={id}
              name="Volume change"
              fallback={0}
              min={-60}
              max={40}
              step={1}
              value={fx.gainDb}
              onChange={(v) => setFx('gainDb', v)}
            />
          )}
        </Field>
        <div className="hidden sm:block" />
        <EffectActions
          editor={editor}
          busyKey="gain"
          applyLabel="Change volume"
          disabledReason={fx.gainDb === 0 ? 'Set a volume change other than 0 dB first.' : null}
          onPreview={() =>
            void editor.preview('gain', 'Volume change', (slice) =>
              applyGain(slice, null, fx.gainDb),
            )
          }
          onApply={() =>
            void editor.applyFx(
              'gain',
              `Volume ${fx.gainDb > 0 ? '+' : ''}${fx.gainDb} dB`,
              (c, span) => applyGain(c, span, fx.gainDb),
            )
          }
          extra={
            <ActionButton
              icon={Gauge}
              label="Normalise peak to −1 dB"
              tip="Make the loudest point −1 dB: as loud as it gets without crackling"
              disabledReason={busy}
              className={secondaryButton}
              onClick={() =>
                void editor.applyFx('gain', 'Normalise peak', (c, span) =>
                  normalizePeak(c, span, -1),
                )
              }
            />
          }
        />
      </Section>
    </>
  )
}
