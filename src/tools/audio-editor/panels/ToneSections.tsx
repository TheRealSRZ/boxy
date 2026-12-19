import { Activity } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Choices } from '../../../components/Controls'
import { Check, Field, Section } from '../../../components/Form'
import { NumberInput } from '../../../components/NumberInput'
import { chipButton, secondaryButton } from '../../../lib/formStyles'
import {
  COMPRESSOR_PRESETS,
  fxArgs,
  HIGH_CUTS,
  isFlatEq,
  LOW_CUTS,
  targetLufs,
  type CompressorPreset,
} from '../fxSettings'
import type { Clip, Span } from '../lib/clip'
import type { EqOptions } from '../lib/filters'
import type { LoudnessReport } from '../lib/loudness'
import { runFx } from '../workerFx'
import { ActsOn, BusyLine, EffectActions } from './common'
import { busyReason } from './text'
import { ActionButton } from './Tip'
import type { PanelProps } from './types'
import { useWorkerFx } from './useWorkerFx'

/** A labelled group inside a section */
export function SubGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-4 border-t border-line pt-4 first:border-t-0 first:pt-0 sm:col-span-2 sm:grid-cols-2">
      <h3 className="text-sm font-semibold text-ink sm:col-span-2">{title}</h3>
      {children}
    </div>
  )
}

/** A number box with its label, for the many small settings here */
export function NumField({
  label,
  name,
  value,
  onChange,
  min,
  max,
  step,
  fallback,
  help,
  hint,
}: {
  label: string
  name: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step: number
  fallback: number
  help?: ReactNode
  hint?: ReactNode
}) {
  return (
    <Field label={label} help={help} hint={hint}>
      {(id) => (
        <NumberInput
          id={id}
          name={name}
          fallback={fallback}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={onChange}
        />
      )}
    </Field>
  )
}

/** -16 → "−16", with a real minus sign */
const minus = (n: number | string) => String(n).replace('-', '−')

const fmt = (n: number, unit: string) =>
  Number.isFinite(n) ? `${minus(n.toFixed(1))} ${unit}` : 'Silent'

export function ToneSections(p: PanelProps) {
  return (
    <>
      <LoudnessSection {...p} />
      <EqSection {...p} />
      <DynamicsSection {...p} />
    </>
  )
}

function LoudnessSection(p: PanelProps) {
  const { editor, fx, setFx } = p
  const { clip, selection } = editor.state
  const [measured, setMeasured] = useState<{
    report: LoudnessReport
    clip: Clip
    selection: Span | null
  } | null>(null)
  const target = targetLufs(fx)
  const stale =
    measured &&
    (measured.clip !== clip ||
      measured.selection?.start !== selection?.start ||
      measured.selection?.end !== selection?.end)

  function measure() {
    void editor.run('loudness-measure', 'Measure loudness', async (rc) => {
      const s = editor.state
      const r = await runFx(s.clip, s.selection, 'measureLoudness', fxArgs(fx), rc.signal)
      if (r.report) setMeasured({ report: r.report, clip: s.clip, selection: s.selection })
    })
  }

  function normalize() {
    let result: { gainDb?: number; limited?: boolean } = {}
    void editor
      .applyFx('loudness', `Loudness ${minus(target)} LUFS`, async (c, span, rc) => {
        const r = await runFx(c, span, 'normalizeLoudness', fxArgs(fx), rc.signal)
        result = r
        return r.clip!
      })
      .then((done) => {
        if (!done || result.gainDb === undefined) return
        const g = result.gainDb
        editor.announce(
          `${g >= 0 ? 'Raised' : 'Lowered'} by ${Math.abs(g).toFixed(1)} dB to ${minus(target)} LUFS.${result.limited ? ` A limiter kept the peaks under ${minus(fx.ceilingDb)} dBTP.` : ''}`,
        )
      })
  }

  return (
    <Section
      title="Loudness"
      description={<ActsOn clip={clip} selection={selection} />}
      help="Loudness in LUFS is how loud it sounds, the way streaming services and broadcasters measure it. True peak is the highest point after playback smoothing. Range is how much the loudness varies."
    >
      <div className="space-y-3 sm:col-span-2">
        <ActionButton
          icon={Activity}
          label="Measure loudness"
          disabledReason={busyReason(editor)}
          className={secondaryButton}
          onClick={measure}
        />
        {measured && (
          <dl
            className={`grid grid-cols-3 gap-2 ${stale ? 'opacity-60' : ''}`}
            aria-label="Loudness measured"
          >
            {[
              ['Loudness', fmt(measured.report.integrated, 'LUFS')],
              ['True peak', fmt(measured.report.truePeak, 'dBTP')],
              ['Range', fmt(measured.report.range, 'LU')],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-line bg-sunken px-3 py-2">
                <dt className="text-xs text-ink-3">{k}</dt>
                <dd className="font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {stale && (
          <p className="text-xs text-ink-3">
            Measured before the last change. Measure again for current numbers.
          </p>
        )}
        <BusyLine editor={editor} keys={['loudness-measure']} />
      </div>
      <Choices
        label="Target loudness"
        name="ae-loudness-target"
        value={fx.loudnessTarget}
        onChange={(v) => setFx('loudnessTarget', v)}
        columns="grid-cols-2 sm:grid-cols-4"
        help="Streaming services turn louder tracks down to their level, so going louder than the target doesn't help. Podcasts usually aim for −16, TV and radio in Europe for −23."
        choices={[
          { id: 'streaming', label: '−14 LUFS', note: 'Spotify, YouTube' },
          { id: 'podcast', label: '−16 LUFS', note: 'Podcasts, Apple' },
          { id: 'broadcast', label: '−23 LUFS', note: 'Broadcast (EBU R128)' },
          { id: 'custom', label: 'Custom', note: 'Pick a level' },
        ]}
      />
      {fx.loudnessTarget === 'custom' && (
        <NumField
          label="Target (LUFS)"
          name="Target loudness"
          value={fx.customLufs}
          onChange={(v) => setFx('customLufs', v)}
          min={-40}
          max={-5}
          step={1}
          fallback={-18}
        />
      )}
      <NumField
        label="Peak ceiling (dBTP)"
        name="Peak ceiling"
        value={fx.ceilingDb}
        onChange={(v) => setFx('ceilingDb', v)}
        min={-9}
        max={0}
        step={0.5}
        fallback={-1}
        help="No peak goes above this. −1 leaves room for MP3 and AAC encoding, which can push peaks a little higher."
      />
      <EffectActions
        editor={editor}
        busyKey="loudness"
        applyLabel={`Normalise to ${minus(target)} LUFS`}
        onPreview={() =>
          void editor.preview('loudness', 'Loudness', async (slice, rc) => {
            const r = await runFx(slice, null, 'normalizeLoudness', fxArgs(fx), rc.signal)
            return r.clip!
          })
        }
        onApply={normalize}
      />
    </Section>
  )
}

function EqSection(p: PanelProps) {
  const { editor, fx, setFx } = p
  const { clip, selection } = editor.state
  const run = useWorkerFx(p)
  const set = <K extends keyof EqOptions>(k: K, v: EqOptions[K]) =>
    setFx('eq', { ...fx.eq, [k]: v })
  const nyquist = Math.floor(clip.sampleRate / 2) - 100
  return (
    <Section
      title="EQ"
      description={<ActsOn clip={clip} selection={selection} />}
      help="Bass is around 100 Hz, mid around 1 kHz (voices), treble around 8 kHz. Low cut removes rumble and handling noise under the frequency; high cut removes hiss above it."
    >
      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
        <NumField
          label="Bass (dB)"
          name="Bass"
          value={fx.eq.bass}
          onChange={(v) => set('bass', v)}
          min={-24}
          max={24}
          step={1}
          fallback={0}
        />
        <NumField
          label="Mid (dB)"
          name="Mid"
          value={fx.eq.mid}
          onChange={(v) => set('mid', v)}
          min={-24}
          max={24}
          step={1}
          fallback={0}
        />
        <NumField
          label="Treble (dB)"
          name="Treble"
          value={fx.eq.treble}
          onChange={(v) => set('treble', v)}
          min={-24}
          max={24}
          step={1}
          fallback={0}
        />
      </div>
      <CutField
        label="Low cut (Hz)"
        name="Low cut"
        value={fx.eq.lowCut}
        onChange={(v) => set('lowCut', v)}
        max={1000}
        presets={LOW_CUTS}
      />
      <CutField
        label="High cut (Hz)"
        name="High cut"
        value={fx.eq.highCut}
        onChange={(v) => set('highCut', v)}
        max={Math.max(1000, nyquist)}
        presets={HIGH_CUTS.filter((c) => c.hz < nyquist)}
      />
      <EffectActions
        editor={editor}
        busyKey="eq"
        applyLabel="Apply EQ"
        disabledReason={isFlatEq(fx.eq) ? 'Change bass, mid, treble or a cut first.' : null}
        onPreview={() => void run.preview('eq', 'EQ', 'equalize')}
        onApply={() => void run.apply('eq', 'EQ', 'equalize')}
      />
    </Section>
  )
}

function CutField({
  label,
  name,
  value,
  onChange,
  max,
  presets,
}: {
  label: string
  name: string
  value: number
  onChange: (v: number) => void
  max: number
  presets: { hz: number; label: string }[]
}) {
  return (
    <div className="min-w-0">
      <NumField
        label={label}
        name={name}
        value={value}
        onChange={onChange}
        min={0}
        max={max}
        step={10}
        fallback={0}
        hint="0 = off"
      />
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`${name} presets`}>
        {presets.map((c) => (
          <button
            key={c.hz}
            type="button"
            aria-pressed={value === c.hz}
            className={`${chipButton} font-sans text-xs aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent`}
            onClick={() => onChange(c.hz)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function DynamicsSection(p: PanelProps) {
  const { editor, fx, setFx } = p
  const { clip, selection } = editor.state
  const run = useWorkerFx(p)
  const c = fx.compressor
  const setC = <K extends keyof typeof c>(k: K, v: (typeof c)[K]) => {
    setFx('compressor', { ...c, [k]: v })
    setFx('compressorPreset', 'custom')
  }
  const g = fx.gate
  const setG = <K extends keyof typeof g>(k: K, v: (typeof g)[K]) => setFx('gate', { ...g, [k]: v })

  function pickPreset(v: CompressorPreset) {
    setFx('compressorPreset', v)
    if (v !== 'custom') setFx('compressor', { ...COMPRESSOR_PRESETS[v] })
  }

  return (
    <Section
      title="Dynamics"
      description={<ActsOn clip={clip} selection={selection} />}
      help="The compressor evens out loud and quiet parts. The limiter stops peaks going over a level. The noise gate turns down the quiet bits between words, like hum and breathing."
    >
      <SubGroup title="Compressor">
        <Choices
          label="Compressor"
          name="ae-compressor"
          value={fx.compressorPreset}
          onChange={pickPreset}
          columns="grid-cols-2 sm:grid-cols-4"
          choices={[
            { id: 'gentle', label: 'Gentle', note: 'Music, light touch' },
            { id: 'voice', label: 'Voice', note: 'Speech, podcasts' },
            { id: 'strong', label: 'Strong', note: 'Very even, loud' },
            { id: 'custom', label: 'Custom', note: 'Your own settings' },
          ]}
        />
        {fx.compressorPreset === 'custom' && (
          <>
            <NumField
              label="Threshold (dB)"
              name="Threshold"
              value={c.thresholdDb}
              onChange={(v) => setC('thresholdDb', v)}
              min={-60}
              max={0}
              step={1}
              fallback={-18}
              help="Sound louder than this is turned down."
            />
            <NumField
              label="Ratio (to 1)"
              name="Ratio"
              value={c.ratio}
              onChange={(v) => setC('ratio', v)}
              min={1}
              max={20}
              step={0.5}
              fallback={3}
              help="How much: at 3, sound 3 dB over the threshold comes out 1 dB over."
            />
            <NumField
              label="Attack (ms)"
              name="Attack"
              value={c.attackMs}
              onChange={(v) => setC('attackMs', v)}
              min={0.1}
              max={200}
              step={1}
              fallback={10}
            />
            <NumField
              label="Release (ms)"
              name="Release"
              value={c.releaseMs}
              onChange={(v) => setC('releaseMs', v)}
              min={5}
              max={2000}
              step={10}
              fallback={150}
            />
            <div className="space-y-2 sm:col-span-2">
              <Check
                label="Make up the volume automatically"
                checked={c.makeupDb === null}
                onChange={(v) => setC('makeupDb', v ? null : 0)}
                help="Brings the loudest point back up after compressing, so it isn't quieter overall."
              />
              {c.makeupDb !== null && (
                <div className="sm:w-1/2 sm:pr-2">
                  <NumField
                    label="Make-up gain (dB)"
                    name="Make-up gain"
                    value={c.makeupDb}
                    onChange={(v) => setC('makeupDb', v)}
                    min={-12}
                    max={24}
                    step={1}
                    fallback={0}
                  />
                </div>
              )}
            </div>
          </>
        )}
        <EffectActions
          editor={editor}
          busyKey="compress"
          applyLabel="Apply compressor"
          onPreview={() => void run.preview('compress', 'Compressor', 'compress')}
          onApply={() => void run.apply('compress', 'Compressor', 'compress')}
        />
      </SubGroup>
      <SubGroup title="Limiter">
        <NumField
          label="Ceiling (dB)"
          name="Limiter ceiling"
          value={fx.limitCeilingDb}
          onChange={(v) => setFx('limitCeilingDb', v)}
          min={-24}
          max={0}
          step={0.5}
          fallback={-1}
          help="No sample goes above this level. The limiter looks ahead, so peaks are turned down smoothly instead of clipped."
        />
        <EffectActions
          editor={editor}
          busyKey="limit"
          applyLabel="Apply limiter"
          onPreview={() =>
            void run.preview('limit', 'Limiter', 'limit', { ceilingDb: fx.limitCeilingDb })
          }
          onApply={() =>
            void run.apply('limit', 'Limiter', 'limit', { ceilingDb: fx.limitCeilingDb })
          }
        />
      </SubGroup>
      <SubGroup title="Noise gate">
        <NumField
          label="Threshold (dB)"
          name="Gate threshold"
          value={g.thresholdDb}
          onChange={(v) => setG('thresholdDb', v)}
          min={-90}
          max={0}
          step={1}
          fallback={-45}
          help="Sound quieter than this is turned down. Set it between the background noise and the quietest words."
        />
        <NumField
          label="Turn down by (dB)"
          name="Gate reduction"
          value={g.reductionDb}
          onChange={(v) => setG('reductionDb', v)}
          min={-90}
          max={0}
          step={1}
          fallback={-40}
          help="−90 is silence. A smaller amount, like −20, sounds more natural."
        />
        <NumField
          label="Attack (ms)"
          name="Gate attack"
          value={g.attackMs}
          onChange={(v) => setG('attackMs', v)}
          min={0.1}
          max={100}
          step={1}
          fallback={5}
        />
        <NumField
          label="Hold (ms)"
          name="Gate hold"
          value={g.holdMs}
          onChange={(v) => setG('holdMs', v)}
          min={0}
          max={1000}
          step={10}
          fallback={80}
          help="How long it stays open after the sound drops, so word endings aren't cut."
        />
        <NumField
          label="Release (ms)"
          name="Gate release"
          value={g.releaseMs}
          onChange={(v) => setG('releaseMs', v)}
          min={1}
          max={2000}
          step={10}
          fallback={120}
        />
        <div className="hidden sm:block" />
        <EffectActions
          editor={editor}
          busyKey="gate"
          applyLabel="Apply noise gate"
          onPreview={() => void run.preview('gate', 'Noise gate', 'noiseGate')}
          onApply={() => void run.apply('gate', 'Noise gate', 'noiseGate')}
        />
      </SubGroup>
    </Section>
  )
}
