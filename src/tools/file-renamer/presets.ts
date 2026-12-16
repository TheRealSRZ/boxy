import { presetStore, type Preset as StoredPreset } from '../../lib/presets'
import { DEFAULT_ADVANCED, DEFAULT_OPTIONS, type RenameOptions } from './logic'

export type Preset = StoredPreset<RenameOptions>

export const renamerPresets = presetStore<RenameOptions>('boxy-renamer-presets', (o) => ({
  ...DEFAULT_OPTIONS,
  ...o,
  advanced: { ...DEFAULT_ADVANCED, ...o.advanced },
}))
