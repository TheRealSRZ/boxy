/** Settings for the editor's effects and options, with their defaults. Pure. */
import type { FadeCurve } from './lib/effects'
import {
  DEFAULT_COMPRESSOR,
  DEFAULT_ECHO,
  DEFAULT_GATE,
  FLAT_EQ,
  type CompressorOptions,
  type EchoOptions,
  type EqOptions,
  type GateOptions,
} from './lib/filters'
import { DEFAULT_SILENCE, type SilenceOptions } from './lib/silence'
import type { FxArgs } from './workerFx'

/** Editor toggles that change how edits behave (counted on the Advanced tab's badge) */
export interface EditorOptions {
  /** Selection edges and the cursor snap to the nearest zero crossing */
  snapToZero: boolean
  /** A short crossfade where cuts join, so they don't click */
  crossfade: boolean
  /** Shape of every fade */
  curve: FadeCurve
}

export const DEFAULT_OPTIONS: EditorOptions = {
  snapToZero: false,
  crossfade: true,
  curve: 'linear',
}

export function countOptions(o: EditorOptions): number {
  return (Object.keys(DEFAULT_OPTIONS) as (keyof EditorOptions)[]).filter(
    (k) => o[k] !== DEFAULT_OPTIONS[k],
  ).length
}

export type LoudnessTarget = 'streaming' | 'podcast' | 'broadcast' | 'custom'

export const LOUDNESS_TARGETS: Record<Exclude<LoudnessTarget, 'custom'>, number> = {
  streaming: -14,
  podcast: -16,
  broadcast: -23,
}

export type CompressorPreset = 'gentle' | 'voice' | 'strong' | 'custom'

export const COMPRESSOR_PRESETS: Record<Exclude<CompressorPreset, 'custom'>, CompressorOptions> = {
  gentle: { thresholdDb: -20, ratio: 2, attackMs: 20, releaseMs: 250, makeupDb: null },
  voice: { ...DEFAULT_COMPRESSOR },
  strong: { thresholdDb: -26, ratio: 6, attackMs: 3, releaseMs: 100, makeupDb: null },
}

/** Every effect's settings, kept while the page is open */
export interface FxSettings {
  fadeIn: number
  fadeOut: number
  gainDb: number
  insertSeconds: number
  loudnessTarget: LoudnessTarget
  customLufs: number
  ceilingDb: number
  eq: EqOptions
  compressorPreset: CompressorPreset
  compressor: CompressorOptions
  limitCeilingDb: number
  gate: GateOptions
  denoise: 1 | 2 | 3
  silence: SilenceOptions
  keepPauseSeconds: number
  tempo: number
  semitones: number
  echo: EchoOptions
  pan: number
}

export const DEFAULT_FX: FxSettings = {
  fadeIn: 2,
  fadeOut: 3,
  gainDb: 3,
  insertSeconds: 1,
  loudnessTarget: 'podcast',
  customLufs: -18,
  ceilingDb: -1,
  eq: { ...FLAT_EQ },
  compressorPreset: 'voice',
  compressor: { ...DEFAULT_COMPRESSOR },
  limitCeilingDb: -1,
  gate: { ...DEFAULT_GATE },
  denoise: 2,
  silence: { ...DEFAULT_SILENCE },
  keepPauseSeconds: 0.4,
  tempo: 1,
  semitones: 0,
  echo: { ...DEFAULT_ECHO },
  pan: 0,
}

export function targetLufs(fx: FxSettings): number {
  return fx.loudnessTarget === 'custom' ? fx.customLufs : LOUDNESS_TARGETS[fx.loudnessTarget]
}

export function isFlatEq(eq: EqOptions): boolean {
  return eq.bass === 0 && eq.mid === 0 && eq.treble === 0 && eq.lowCut === 0 && eq.highCut === 0
}

/** Presets for the low cut and high cut, in Hz (0 = off) */
export const LOW_CUTS: { hz: number; label: string }[] = [
  { hz: 0, label: 'Off' },
  { hz: 40, label: '40 Hz deep rumble' },
  { hz: 80, label: '80 Hz voice rumble' },
  { hz: 120, label: '120 Hz thin voice' },
]

export const HIGH_CUTS: { hz: number; label: string }[] = [
  { hz: 0, label: 'Off' },
  { hz: 12000, label: '12 kHz hiss' },
  { hz: 8000, label: '8 kHz softer' },
  { hz: 3400, label: '3.4 kHz telephone' },
]

/** The settings the effects worker needs */
export function fxArgs(fx: FxSettings): FxArgs {
  return {
    targetLufs: targetLufs(fx),
    ceilingDb: fx.ceilingDb,
    eq: fx.eq,
    compressor: fx.compressor,
    gate: fx.gate,
    echo: fx.echo,
  }
}
