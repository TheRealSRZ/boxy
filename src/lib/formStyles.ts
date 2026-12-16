/*
 * Shared class names, so every tool's controls look and behave the same.
 * Colours come from the tokens in src/index.css.
 */

export const inputClass =
  'block min-h-10 w-full rounded-lg border border-input bg-surface px-3 py-2 text-base text-ink placeholder:text-ink-3 hover:border-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-3 aria-[invalid=true]:border-danger sm:text-sm'

const buttonBase =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50'

/** The one main action in a panel */
export const primaryButton = `${buttonBase} bg-accent text-on-accent shadow-card hover:bg-accent-hover`

/** Other actions */
export const secondaryButton = `${buttonBase} border border-line bg-surface text-ink shadow-card hover:border-input hover:bg-hover`

/** Small secondary action inside a form */
export const smallButton =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink hover:border-input hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50'

/** Quiet text action, like "Reset rules" */
export const textButton =
  'inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50'

/** Clickable token chip, like {name} */
export const chipButton =
  'inline-flex min-h-8 items-center rounded-md border border-accent-line bg-accent-soft px-2 font-mono text-sm text-accent-text hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/** A large radio choice drawn as a card (formats, fit modes…) */
export function choiceClass(on: boolean, extra = ''): string {
  return [
    'flex cursor-pointer flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-sm',
    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
    on
      ? 'border-accent bg-accent-soft text-ink ring-1 ring-accent ring-inset'
      : 'border-line bg-surface hover:border-input hover:bg-hover',
    extra,
  ].join(' ')
}

/** Colour swatch input */
export const colourInput = 'h-10 w-14 cursor-pointer rounded-lg border border-input bg-surface p-1'

/** Parse a number input, falling back when it's empty or invalid */
export function num(v: string, fallback: number): number {
  return v === '' || Number.isNaN(Number(v)) ? fallback : Number(v)
}
