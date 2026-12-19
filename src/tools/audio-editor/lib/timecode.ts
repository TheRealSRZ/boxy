// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Times as people type and read them. Pure functions. */

const todo = (): never => {
  throw new Error('Not built yet')
}

/** 75.25 → "1:15.250"; hours when needed ("1:02:03.000"); `decimals` 0-3 */
export function formatTime(seconds: number, decimals = 3): string {
  return todo()
}

/**
 * "90", "1:30", "1:30.5", "1:02:03.25", "90s", "1m30s" → seconds, or null when
 * it can't be read
 */
export function parseTime(text: string): number | null {
  return todo()
}
