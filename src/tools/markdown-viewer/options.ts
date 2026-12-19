/** How a document looks. Saved in presets. */
export interface ViewOptions {
  /** Typeface: GitHub's system fonts, Boxy's Atkinson Hyperlegible, or a book-like serif */
  font: 'github' | 'boxy' | 'serif'
  /** Text size in percent */
  size: number
  width: 'narrow' | 'normal' | 'full'
  /** Page colours: follow Boxy's light/dark switch, or always one of them */
  theme: 'site' | 'light' | 'dark'
  /** Show the list of headings beside the document */
  outline: boolean
  advanced: AdvancedOptions
}

export interface AdvancedOptions {
  /** Boxy Markdown: coloured text, highlights, badges, boxes, extra callouts */
  boxy: boolean
  /** Treat every line break as a break, like GitHub comments (files don't) */
  breaks: boolean
  math: boolean
  diagrams: boolean
  emoji: boolean
  highlight: boolean
  frontMatter: boolean
  /** Load images from other websites without asking */
  webImages: boolean
  wrapCode: boolean
}

export const DEFAULT_ADVANCED: AdvancedOptions = {
  boxy: true,
  breaks: false,
  math: true,
  diagrams: true,
  emoji: true,
  highlight: true,
  frontMatter: true,
  webImages: false,
  wrapCode: false,
}

export const DEFAULT_OPTIONS: ViewOptions = {
  font: 'github',
  size: 100,
  width: 'normal',
  theme: 'site',
  outline: true,
  advanced: DEFAULT_ADVANCED,
}

/** How many Advanced settings differ from the defaults */
export function countAdvanced(a: AdvancedOptions): number {
  return (Object.keys(DEFAULT_ADVANCED) as (keyof AdvancedOptions)[]).filter(
    (k) => a[k] !== DEFAULT_ADVANCED[k],
  ).length
}
