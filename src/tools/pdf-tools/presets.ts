import { presetStore, type PresetStore } from '../../lib/presets'
import { DEFAULT_IMAGES_OPTIONS, type ImagesOptions } from './lib/images'
import { DEFAULT_MERGE_OPTIONS, type MergeOptions } from './lib/merge'
import { DEFAULT_DOC_INFO, type DocInfo } from '../../lib/pdfDoc'
import { DEFAULT_SPLIT_OPTIONS, type SplitOptions } from './lib/split'
import { DEFAULT_TO_IMAGES_OPTIONS, type ToImagesOptions } from './lib/toImages'

/** Presets fill in settings added since they were saved, and never hold a password */
function store<T extends object>(key: string, defaults: T): PresetStore<T> {
  const upgrade = (saved: Partial<T>): T => {
    const merged = { ...defaults, ...saved }
    if ('info' in defaults) {
      const info = (saved as { info?: Partial<DocInfo> }).info
      Object.assign(merged, { info: { ...DEFAULT_DOC_INFO, ...info, password: '' } })
    }
    return merged
  }
  const inner = presetStore<T>(key, upgrade)
  return { ...inner, save: (name, options) => inner.save(name, upgrade(options)) }
}

export const mergePresets = store<MergeOptions>('boxy-pdf-merge-presets', DEFAULT_MERGE_OPTIONS)
export const splitPresets = store<SplitOptions>('boxy-pdf-split-presets', DEFAULT_SPLIT_OPTIONS)
export const imagesPresets = store<ImagesOptions>('boxy-pdf-images-presets', DEFAULT_IMAGES_OPTIONS)
export const toImagesPresets = store<ToImagesOptions>(
  'boxy-pdf-to-images-presets',
  DEFAULT_TO_IMAGES_OPTIONS,
)

/** Loading a preset keeps the password already typed */
export function keepPassword<T extends { info: DocInfo }>(loaded: T, current: T): T {
  return { ...loaded, info: { ...loaded.info, password: current.info.password } }
}
