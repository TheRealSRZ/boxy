import { presetStore } from '../../lib/presets'
import { DEFAULT_IMAGE_ADVANCED, DEFAULT_IMAGE_OPTIONS, type ImageOptions } from './logic'

export const imagePresets = presetStore<ImageOptions>('boxy-image-presets', (o) => ({
  ...DEFAULT_IMAGE_OPTIONS,
  ...o,
  advanced: { ...DEFAULT_IMAGE_ADVANCED, ...o.advanced },
}))
