/**
 * The cut point nearest to `at` (a boundary between samples, 0..length) where
 * the sound crosses zero, within `radius` samples; `at` itself when there's
 * none. A cut between samples i-1 and i is called i. Cutting there avoids clicks.
 */
export function nearestZeroCrossing(ch: Float32Array, at: number, radius: number): number {
  const n = ch.length
  const p = Math.round(at)
  // The clip's own ends are clean cuts already
  if (p <= 0 || p >= n) return Math.max(0, Math.min(n, p))
  const isCross = (i: number) => {
    const a = ch[i - 1]
    const b = ch[i]
    return a === 0 || b === 0 || a < 0 !== b < 0
  }
  for (let d = 0; d <= radius; d++) {
    const r = p + d
    if (r < n && isCross(r)) return r
    const l = p - d
    if (l > 0 && isCross(l)) return l
    if (r >= n && l <= 0) break
  }
  return p
}
