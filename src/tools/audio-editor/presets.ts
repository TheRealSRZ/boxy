import { presetStore } from '../../lib/presets'
import { DEFAULT_EXPORT, type ExportOptions } from './lib/exportPlan'

/** Saved export settings. Old presets get settings added since they were saved. */
export const exportPresets = presetStore<ExportOptions>('boxy-audio-editor-presets', (saved) => ({
  ...DEFAULT_EXPORT,
  ...saved,
}))
