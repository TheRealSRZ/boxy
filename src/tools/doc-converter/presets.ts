import { presetStore, type PresetStore } from '../../lib/presets'
import { DEFAULT_TO_DOCX, type ToDocxOptions } from './lib/toDocx'
import { DEFAULT_TO_PDF, type ToPdfOptions } from './lib/toPdf'

/** Presets fill in settings added since they were saved, and never hold a password */
function store<T extends object>(key: string, defaults: T): PresetStore<T> {
  const upgrade = (saved: Partial<T>): T => {
    const merged = { ...defaults, ...saved }
    if ('password' in merged) Object.assign(merged, { password: '' })
    return merged
  }
  const inner = presetStore<T>(key, upgrade)
  return { ...inner, save: (name, options) => inner.save(name, upgrade(options)) }
}

export const toPdfPresets = store<ToPdfOptions>('boxy-doc-to-pdf-presets', DEFAULT_TO_PDF)
export const toDocxPresets = store<ToDocxOptions>('boxy-doc-to-docx-presets', DEFAULT_TO_DOCX)
