/** Times typed by people: "90", "1:30", "1:02:03.5" or "12.5s" */

export type ParsedTime = { ok: true; seconds: number | null } | { ok: false; error: string }

/** Empty text is allowed and means "not set" (null) */
export function parseTime(text: string): ParsedTime {
  const t = text.trim().replace(/s$/i, '').replace(',', '.')
  if (!t) return { ok: true, seconds: null }
  const parts = t.split(':')
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p)))
    return { ok: false, error: 'Use seconds (90) or minutes:seconds (1:30).' }
  if (parts.slice(0, -1).some((p) => p.includes('.')))
    return { ok: false, error: 'Only the seconds can have a decimal point, like 1:30.5.' }
  const nums = parts.map(Number)
  if (parts.length > 1 && nums.slice(1).some((n) => n >= 60))
    return { ok: false, error: 'Minutes and seconds go up to 59.' }
  const seconds = nums.reduce((total, n) => total * 60 + n, 0)
  return { ok: true, seconds }
}

/** 83.5 → "1:23.5"; whole seconds have no decimals */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds * 10) / 10)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = s - h * 3600 - m * 60
  const sec = (Number.isInteger(rest) ? String(rest) : rest.toFixed(1)).padStart(
    Number.isInteger(rest) ? 2 : 4,
    '0',
  )
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** For ffmpeg's -ss and -t: plain seconds with up to 3 decimals */
export function ffTime(seconds: number): string {
  return String(Math.round(seconds * 1000) / 1000)
}

export interface Trim {
  start: number
  /** Length to keep, or null for "to the end" */
  length: number | null
}

/** A start and end (both optional) as a trim, or why they don't work */
export function trimFromText(start: string, end: string): Trim | { error: string } {
  const a = parseTime(start)
  const b = parseTime(end)
  if (!a.ok) return { error: `Start: ${a.error}` }
  if (!b.ok) return { error: `End: ${b.error}` }
  const s = a.seconds ?? 0
  if (b.seconds !== null && b.seconds <= s) return { error: 'End must be after the start.' }
  return { start: s, length: b.seconds === null ? null : b.seconds - s }
}

/** A start and a length in seconds */
export function trimFromLength(start: string, length: string): Trim | { error: string } {
  const a = parseTime(start)
  const b = parseTime(length)
  if (!a.ok) return { error: `Start: ${a.error}` }
  if (!b.ok) return { error: `Length: ${b.error}` }
  if (b.seconds !== null && b.seconds <= 0) return { error: 'Length must be more than 0.' }
  return { start: a.seconds ?? 0, length: b.seconds }
}

/** How long the kept part of a `duration`-second file is */
export function trimmedLength(trim: Trim, duration: number): number {
  const left = Math.max(0, duration - trim.start)
  return trim.length === null ? left : Math.min(left, trim.length)
}
