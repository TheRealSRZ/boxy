import { presetStore } from '../../lib/presets'
import { DEFAULT_ADVANCED, DEFAULT_OPTIONS, type ViewOptions } from './options'

export const viewerPresets = presetStore<ViewOptions>('boxy-markdown-presets', (o) => ({
  ...DEFAULT_OPTIONS,
  ...o,
  advanced: { ...DEFAULT_ADVANCED, ...o.advanced },
}))
