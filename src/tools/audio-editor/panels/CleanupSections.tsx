import {
  ArrowLeftRight,
  FlipVertical2,
  Rewind,
  Scissors,
  Minus,
  Speaker,
  Headphones,
  Ear,
  Waves,
} from 'lucide-react'
import { Choices } from '../../../components/Controls'
import { Section } from '../../../components/Form'
import { secondaryButton } from '../../../lib/formStyles'
import type { Clip } from '../lib/clip'
import {
  balance,
  invert,
  keepChannel,
  removeDc,
  reverse,
  swapChannels,
  toMono,
  toStereo,
} from '../lib/effects'
import { denoiseClip, runFilter, timePitchFilter } from '../lib/ffmpegFx'
import type { ExportProgress } from '../lib/exporter'
import { shortenPauses, trimSilenceEnds } from '../lib/silence'
import { formatTime } from '../lib/timecode'
import type { RunContext } from '../useEditor'
import { ActsOn, BusyLine, EffectActions } from './common'
import { busyReason } from './text'
import { ActionButton } from './Tip'
import { NumField, SubGroup } from './ToneSections'
import { useWorkerFx } from './useWorkerFx'
import type { PanelProps } from './types'

/** ffmpeg's progress, worded for the busy line */
function ffmpegProgress(rc: RunContext) {
  return (p: ExportProgress) =>
    rc.progress(
      p.fraction,
      p.step === 'download' ? 'Downloading the effects engine (one time)…' : undefined,
    )
}

/**
 * Noise reduction over a slice. The noise is measured on the quietest part of
 * the whole clip, so a selection without a pause still gets a good profile.
 */
function denoiseSlice(strength: 1 | 2 | 3, whole: Clip) {
  return (slice: Clip, rc: RunContext) =>
    denoiseClip(slice, strength, ffmpegProgress(rc), rc.signal, whole)
}

/** Run an ffmpeg filter over a slice */
function filterSlice(filter: string) {
  return (slice: Clip, rc: RunContext) => runFilter(slice, filter, ffmpegProgress(rc), rc.signal)
}

export function CleanupSections(p: PanelProps) {
  return (
    <>
      <CleanUpSection {...p} />
      <TimePitchSection {...p} />
      <ReverseEchoSection {...p} />
      <ChannelsSection {...p} />
    </>
  )
}

function CleanUpSection(p: PanelProps) {
  const { editor, fx, setFx } = p
  const { clip, selection } = editor.state
  const busy = busyReason(editor)
  const strengthName = ['', 'Light', 'Medium', 'Strong'][fx.denoise]
  const silence = fx.silence
  const setSilence = <K extends keyof typeof silence>(k: K, v: (typeof silence)[K]) =>
    setFx('silence', { ...silence, [k]: v })

  return (
    <Section
      title="Clean up"
      help="Noise reduction lowers steady background noise such as hiss, hum and fans. Stronger removes more but can make voices sound watery. The first use downloads the effects engine once."
    >
      <SubGroup title="Noise reduction">
        <p className="-mt-2 text-sm text-ink-3 sm:col-span-2">
          <ActsOn clip={clip} selection={selection} />
        </p>
        <Choices
          label="Strength"
          name="ae-denoise"
          value={fx.denoise}
          onChange={(v) => setFx('denoise', v)}
          columns="grid-cols-3"
          choices={[
            { id: 1, label: 'Light', note: 'Faint hiss' },
            { id: 2, label: 'Medium', note: 'Most rooms' },
            { id: 3, label: 'Strong', note: 'Loud noise' },
          ]}
        />
        <EffectActions
          editor={editor}
          busyKey="denoise"
          applyLabel="Reduce noise"
          onPreview={() =>
            void editor.preview('denoise', 'Noise reduction', denoiseSlice(fx.denoise, clip))
          }
          onApply={() =>
            void editor.applyToSlice(
              'denoise',
              `Noise reduction (${strengthName.toLowerCase()})`,
              denoiseSlice(fx.denoise, clip),
            )
          }
          extra={
            <ActionButton
              icon={Minus}
              label="Remove DC offset"
              tip="Centre a wave that sits above or below the middle line, which some cheap recorders cause"
              disabledReason={busy}
              className={secondaryButton}
              onClick={() => void editor.applyFx('denoise', 'Remove DC offset', removeDc)}
            />
          }
        />
      </SubGroup>
      <SubGroup title="Silence">
        <p className="-mt-2 text-sm text-ink-3 sm:col-span-2">
          <ActsOn clip={clip} selection={null} whole />
        </p>
        <NumField
          label="Quieter than (dB)"
          name="Silence level"
          value={silence.thresholdDb}
          onChange={(v) => setSilence('thresholdDb', v)}
          min={-90}
          max={-10}
          step={1}
          fallback={-45}
          help="Anything quieter than this counts as silence. Raise it (towards −30) if the background is noisy."
        />
        <NumField
          label="Pauses longer than (seconds)"
          name="Pause length"
          value={silence.minSeconds}
          onChange={(v) => setSilence('minSeconds', v)}
          min={0.05}
          max={30}
          step={0.1}
          fallback={0.5}
        />
        <NumField
          label="Shorten pauses to (seconds)"
          name="Pause kept"
          value={fx.keepPauseSeconds}
          onChange={(v) => setFx('keepPauseSeconds', v)}
          min={0}
          max={10}
          step={0.1}
          fallback={0.4}
          help="Each long pause is cut down to this length, with a short crossfade, so speech keeps a natural rhythm."
        />
        <div className="hidden sm:block" />
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <ActionButton
            icon={Scissors}
            label="Trim silence at the ends"
            tip="Cut quiet parts from the very start and end"
            disabledReason={busy}
            className={secondaryButton}
            onClick={() => {
              const before = clip.channels[0].length
              void editor
                .applyEdit('silence', 'Trim silence', (s) => ({
                  edit: trimSilenceEnds(s.clip, silence),
                  selection: null,
                  cursor: 0,
                }))
                .then((r) => r && announceShorter(before, r.edit.clip, 'Trimmed'))
            }}
          />
          <ActionButton
            icon={Waves}
            label="Shorten long pauses"
            disabledReason={
              busy ??
              (fx.keepPauseSeconds >= silence.minSeconds
                ? 'Set “Shorten pauses to” below “Pauses longer than” first.'
                : null)
            }
            className={secondaryButton}
            onClick={() => {
              const before = clip.channels[0].length
              void editor
                .applyEdit('silence', 'Shorten pauses', (s) => ({
                  edit: shortenPauses(s.clip, silence, fx.keepPauseSeconds),
                  selection: null,
                }))
                .then((r) => r && announceShorter(before, r.edit.clip, 'Shortened pauses'))
            }}
          />
        </div>
        <BusyLine editor={editor} keys={['silence']} />
      </SubGroup>
    </Section>
  )

  function announceShorter(before: number, after: Clip, what: string) {
    const cut = (before - after.channels[0].length) / after.sampleRate
    editor.announce(
      cut > 0
        ? `${what}: ${formatTime(cut, 1)} shorter.`
        : 'No silence long enough was found. Try a higher level or shorter pauses.',
    )
  }
}

function TimePitchSection({ editor, fx, setFx }: PanelProps) {
  const { clip, selection } = editor.state
  const filter = timePitchFilter({ tempo: fx.tempo, semitones: fx.semitones }, clip.sampleRate)
  const label =
    fx.tempo !== 1 && fx.semitones !== 0
      ? 'Speed and pitch'
      : fx.tempo !== 1
        ? `Speed ×${fx.tempo}`
        : `Pitch ${fx.semitones > 0 ? '+' : ''}${fx.semitones}`
  return (
    <Section
      title="Speed and pitch"
      description={<ActsOn clip={clip} selection={selection} />}
      help="Speed changes how fast it plays without making voices higher or lower. Pitch makes it higher or lower without changing the length; 12 semitones is one octave. The first use downloads the effects engine once."
    >
      <NumField
        label="Speed (×)"
        name="Speed"
        value={fx.tempo}
        onChange={(v) => setFx('tempo', v)}
        min={0.5}
        max={2}
        step={0.05}
        fallback={1}
        hint="1 = unchanged, 1.25 = a quarter faster"
      />
      <NumField
        label="Pitch (semitones)"
        name="Pitch"
        value={fx.semitones}
        onChange={(v) => setFx('semitones', v)}
        min={-12}
        max={12}
        step={1}
        fallback={0}
        hint="0 = unchanged, +12 = an octave up"
      />
      <EffectActions
        editor={editor}
        busyKey="timepitch"
        applyLabel={
          fx.tempo !== 1 && fx.semitones === 0
            ? 'Change speed'
            : fx.semitones !== 0 && fx.tempo === 1
              ? 'Change pitch'
              : 'Change speed and pitch'
        }
        disabledReason={filter ? null : 'Set a speed other than 1 or a pitch other than 0 first.'}
        onPreview={() => filter && void editor.preview('timepitch', label, filterSlice(filter))}
        onApply={() => filter && void editor.applyToSlice('timepitch', label, filterSlice(filter))}
      />
    </Section>
  )
}

function ReverseEchoSection(p: PanelProps) {
  const { editor, fx, setFx } = p
  const { clip, selection } = editor.state
  const busy = busyReason(editor)
  const run = useWorkerFx(p)
  const e = fx.echo
  const setE = <K extends keyof typeof e>(k: K, v: (typeof e)[K]) => setFx('echo', { ...e, [k]: v })
  return (
    <Section
      title="Reverse, invert and echo"
      description={<ActsOn clip={clip} selection={selection} />}
      help="Reverse plays it backwards. Invert flips the wave upside down: it sounds the same, but can fix a channel that cancels the other out. Echo repeats the sound, fading each time."
    >
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <ActionButton
          icon={Rewind}
          label="Reverse"
          tip="Play it backwards"
          disabledReason={busy}
          className={secondaryButton}
          onClick={() => void editor.applyFx('reverse', 'Reverse', reverse)}
        />
        <ActionButton
          icon={FlipVertical2}
          label="Invert"
          tip="Flip the wave upside down"
          disabledReason={busy}
          className={secondaryButton}
          onClick={() => void editor.applyFx('reverse', 'Invert', invert)}
        />
      </div>
      <BusyLine editor={editor} keys={['reverse']} />
      <SubGroup title="Echo">
        <NumField
          label="Delay (ms)"
          name="Echo delay"
          value={e.delayMs}
          onChange={(v) => setE('delayMs', v)}
          min={10}
          max={2000}
          step={10}
          fallback={250}
        />
        <NumField
          label="Repeats (feedback, 0–0.9)"
          name="Echo feedback"
          value={e.feedback}
          onChange={(v) => setE('feedback', v)}
          min={0}
          max={0.9}
          step={0.05}
          fallback={0.35}
          help="How much of each echo comes back again. Higher means more, longer repeats."
        />
        <NumField
          label="Echo level (mix, 0–1)"
          name="Echo level"
          value={e.mix}
          onChange={(v) => setE('mix', v)}
          min={0}
          max={1}
          step={0.05}
          fallback={0.3}
        />
        <div className="hidden sm:block" />
        <EffectActions
          editor={editor}
          busyKey="echo"
          applyLabel="Add echo"
          onPreview={() => void run.preview('echo', 'Echo', 'echo')}
          onApply={() => void run.apply('echo', 'Echo', 'echo')}
        />
      </SubGroup>
    </Section>
  )
}

function ChannelsSection({ editor, fx, setFx }: PanelProps) {
  const { clip, selection } = editor.state
  const busy = busyReason(editor)
  const n = clip.channels.length
  const mono = n === 1
  const notStereo = mono ? 'This clip is mono: it has one channel.' : null
  return (
    <Section
      title="Channels"
      description={
        <>
          This clip is{' '}
          <span className="font-medium text-ink-2">
            {mono ? 'mono' : n === 2 ? 'stereo' : `${n} channels`}
          </span>
          . Channel changes act on the whole clip.
        </>
      }
      help="Mono mixes all channels into one, which suits voice and halves lossless files. Make stereo copies mono to both sides. Keep left or right is for recordings where one side is empty or noisy."
    >
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <ActionButton
          icon={Speaker}
          label="Make mono"
          disabledReason={busy ?? (mono ? 'This clip is mono already.' : null)}
          className={secondaryButton}
          onClick={() => void editor.applyWhole('channels', 'Make mono', toMono)}
        />
        <ActionButton
          icon={Headphones}
          label="Make stereo"
          disabledReason={busy ?? (n === 2 ? 'This clip is stereo already.' : null)}
          className={secondaryButton}
          onClick={() => void editor.applyWhole('channels', 'Make stereo', toStereo)}
        />
        <ActionButton
          icon={ArrowLeftRight}
          label="Swap left and right"
          disabledReason={busy ?? notStereo}
          className={secondaryButton}
          onClick={() => void editor.applyWhole('channels', 'Swap left and right', swapChannels)}
        />
        <ActionButton
          icon={Ear}
          label="Keep left only"
          tip="Make it mono from the left channel"
          disabledReason={busy ?? notStereo}
          className={secondaryButton}
          onClick={() => void editor.applyWhole('channels', 'Keep left', (c) => keepChannel(c, 0))}
        />
        <ActionButton
          icon={Ear}
          label="Keep right only"
          tip="Make it mono from the right channel"
          disabledReason={busy ?? notStereo}
          className={secondaryButton}
          onClick={() => void editor.applyWhole('channels', 'Keep right', (c) => keepChannel(c, 1))}
        />
      </div>
      <BusyLine editor={editor} keys={['channels']} />
      <SubGroup title="Balance">
        <p className="-mt-2 text-sm text-ink-3 sm:col-span-2">
          <ActsOn clip={clip} selection={selection} />
        </p>
        <NumField
          label="Balance (−100 left to 100 right)"
          name="Balance"
          value={fx.pan}
          onChange={(v) => setFx('pan', v)}
          min={-100}
          max={100}
          step={5}
          fallback={0}
        />
        <div className="hidden sm:block" />
        <EffectActions
          editor={editor}
          busyKey="balance"
          applyLabel="Change balance"
          disabledReason={notStereo ?? (fx.pan === 0 ? 'Set a balance other than 0 first.' : null)}
          onPreview={() =>
            void editor.preview('balance', 'Balance', (slice) => balance(slice, null, fx.pan / 100))
          }
          onApply={() =>
            void editor.applyFx(
              'balance',
              `Balance ${fx.pan > 0 ? 'right' : 'left'} ${Math.abs(fx.pan)}`,
              (c, span) => balance(c, span, fx.pan / 100),
            )
          }
        />
      </SubGroup>
    </Section>
  )
}
