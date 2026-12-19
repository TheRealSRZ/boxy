/** The named colours Boxy Markdown understands, as in :green[text] or {green} */
export const PALETTE = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'gray',
] as const

export type PaletteName = (typeof PALETTE)[number]

/** Other spellings people use for the same colours */
const ALIASES: Record<string, PaletteName> = {
  grey: 'gray',
  violet: 'purple',
  cyan: 'teal',
  magenta: 'pink',
}

export function paletteName(word: string | undefined | null): PaletteName | undefined {
  if (!word) return undefined
  const w = word.trim().toLowerCase()
  if ((PALETTE as readonly string[]).includes(w)) return w as PaletteName
  return Object.hasOwn(ALIASES, w) ? ALIASES[w] : undefined
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** "#f80", "ff8800" → "#ff8800"-style hex with a #, or undefined */
export function hexColour(text: string | undefined | null): string | undefined {
  if (!text) return undefined
  const m = HEX.exec(text.trim())
  return m ? `#${m[1].toLowerCase()}` : undefined
}

export type Colour = { name: PaletteName } | { hex: string }

/**
 * Read a colour from a directive's attributes. All of these mean green:
 * {green} {.green} {color=green} {colour=green}; and {#22aa55} or
 * {color=#22aa55} give an exact colour.
 */
export function colourFromAttributes(
  attrs: Record<string, string | null | undefined> | null | undefined,
): Colour | undefined {
  if (!attrs) return undefined
  for (const key of ['color', 'colour', 'c']) {
    const v = attrs[key]
    if (!v) continue
    const name = paletteName(v)
    if (name) return { name }
    const hex = hexColour(v)
    if (hex) return { hex }
  }
  // {#22aa55} is parsed as an id, {.green} as a class
  const fromId = hexColour(attrs.id)
  if (fromId) return { hex: fromId }
  for (const cls of (attrs.class ?? '').split(/\s+/)) {
    const name = paletteName(cls)
    if (name) return { name }
  }
  for (const key of Object.keys(attrs)) {
    const name = paletteName(key)
    if (name) return { name }
  }
  return undefined
}

/** Class names and properties that give an element a colour */
export function colourProps(colour: Colour | undefined, base: string[]): Record<string, unknown> {
  if (!colour) return { className: base }
  if ('name' in colour) return { className: [...base, `boxy-c-${colour.name}`] }
  return { className: [...base, 'boxy-custom'], dataBoxyColor: colour.hex }
}
