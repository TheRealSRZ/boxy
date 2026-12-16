export const inputClass =
  'w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:border-zinc-700 dark:bg-zinc-900'

export const smallButton =
  'rounded-md border border-zinc-300 px-2.5 py-1 text-sm hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800'

/** Parse a number input, falling back when it's empty or invalid */
export function num(v: string, fallback: number): number {
  return v === '' || Number.isNaN(Number(v)) ? fallback : Number(v)
}
