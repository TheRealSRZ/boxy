/** Times as people type and read them. Pure functions. */

/** 75.25 → "1:15.250"; hours when needed ("1:02:03.000"); `decimals` 0-3 */
export function formatTime(seconds: number, decimals = 3): string {
  const d = Math.max(0, Math.min(3, Math.round(decimals)))
  if (!Number.isFinite(seconds)) seconds = 0
  const sign = seconds < 0 ? '-' : ''
  // Round once, in whole units of the last digit, so 59.9996 becomes 1:00.000, never 0:60.000
  const unit = 10 ** d
  const total = Math.round(Math.abs(seconds) * unit)
  const frac = total % unit
  const whole = (total - frac) / unit
  const s = whole % 60
  const m = Math.floor(whole / 60) % 60
  const h = Math.floor(whole / 3600)
  const ss = String(s).padStart(2, '0') + (d ? '.' + String(frac).padStart(d, '0') : '')
  if (h) return `${sign}${h}:${String(m).padStart(2, '0')}:${ss}`
  return `${sign}${m}:${ss}`
}

const NUMBER = /^\d+(?:\.\d*)?$|^\.\d+$/
const UNITS: Record<string, number> = {
  h: 3600,
  hr: 3600,
  hrs: 3600,
  m: 60,
  min: 60,
  mins: 60,
  s: 1,
  sec: 1,
  secs: 1,
  ms: 0.001,
}

/**
 * "90", "1:30", "1:30.5", "1:02:03.25", "90s", "1m30s" → seconds, or null when
 * it can't be read
 */
export function parseTime(text: string): number | null {
  // A decimal comma is fine ("1:30,5"); spaces anywhere are ignored
  const t = text.trim().toLowerCase().replace(/,/g, '.').replace(/\s+/g, '')
  if (!t) return null

  // Plain seconds or h:mm:ss / m:ss, where only the last part may have decimals
  if (/^[\d.:]+$/.test(t)) {
    const parts = t.split(':')
    if (parts.length > 3) return null
    let total = 0
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      const last = i === parts.length - 1
      if (!(last ? NUMBER.test(p) : /^\d+$/.test(p))) return null
      const v = Number(p)
      // Minutes and seconds after a colon stay under 60 ("1:75" is probably a typo)
      if (i > 0 && v >= 60) return null
      total = total * 60 + v
    }
    return Number.isFinite(total) ? total : null
  }

  // Amounts with units: "90s", "1m30s", "1h 2m 3.5s", "250ms", "1.5min"
  const re = /(\d+(?:\.\d*)?|\.\d+)([a-z]+)/g
  let total = 0
  let used = 0
  for (let m = re.exec(t); m; m = re.exec(t)) {
    if (m.index !== used) return null
    const unit = UNITS[m[2]]
    if (unit === undefined) return null
    total += Number(m[1]) * unit
    used = m.index + m[0].length
  }
  if (used !== t.length || used === 0) return null
  return Number.isFinite(total) ? total : null
}
