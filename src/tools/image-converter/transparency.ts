/** Makes a colour transparent: the background, or everything but it. Pure, so it can be unit tested. */

export type TransparencyMode = 'off' | 'background' | 'foreground'

export interface TransparencyOptions {
  mode: TransparencyMode
  /** Find the background colour from the image's edges */
  keyAuto: boolean
  keyColor: string
  /** 0-100: how different a colour can be and still count as background */
  tolerance: number
  /** 0-100: extra range that fades from transparent to solid, for smooth edges */
  softness: number
  /** Only background areas that touch the image's edges (keeps white inside a logo) */
  connectedOnly: boolean
  /** Remove the background colour's tint from semi-transparent edge pixels */
  cleanEdges: boolean
  /** 0-100: opacity of the whole image */
  opacity: number
}

export type RGB = [number, number, number]

/** Largest distance between two RGB colours */
const MAX = Math.sqrt(3 * 255 * 255)

export function hexToRgb(hex: string): RGB {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim())
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 255, 255]
}

export function rgbToHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}

/**
 * The most common colour along the image's edges, ignoring transparent pixels.
 * Colours are grouped into buckets so small noise (JPEG artefacts) doesn't split them.
 */
export function edgeColor(data: Uint8ClampedArray, w: number, h: number): RGB | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4
    if (data[i + 3] < 128) return
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
    const s = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    s.n++
    s.r += data[i]
    s.g += data[i + 1]
    s.b += data[i + 2]
    buckets.set(key, s)
  }
  for (let x = 0; x < w; x++) {
    add(x, 0)
    if (h > 1) add(x, h - 1)
  }
  for (let y = 1; y < h - 1; y++) {
    add(0, y)
    if (w > 1) add(w - 1, y)
  }
  let best: { n: number; r: number; g: number; b: number } | undefined
  for (const s of buckets.values()) if (!best || s.n > best.n) best = s
  return best ? [best.r / best.n, best.g / best.n, best.b / best.n] : null
}

/**
 * Apply transparency in place to RGBA pixels. Returns the background colour used,
 * or null when nothing was changed.
 */
export function applyTransparency(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  o: TransparencyOptions,
): RGB | null {
  const opacity = Math.max(0, Math.min(100, o.opacity)) / 100
  let key: RGB | null = null

  if (o.mode !== 'off') {
    key = o.keyAuto ? edgeColor(data, w, h) : hexToRgb(o.keyColor)
    if (key) {
      const t = (Math.max(0, Math.min(100, o.tolerance)) / 100) * MAX
      const s = (Math.max(0, Math.min(100, o.softness)) / 100) * MAX
      const n = w * h
      // How much each pixel is background: 1 = fully, 0 = not at all
      const bg = new Float32Array(n)
      for (let p = 0, i = 0; p < n; p++, i += 4) {
        const d = Math.hypot(data[i] - key[0], data[i + 1] - key[1], data[i + 2] - key[2])
        bg[p] = d <= t ? 1 : s > 0 && d < t + s ? 1 - (d - t) / s : 0
      }
      if (o.connectedOnly) {
        // Keep only background areas that can be reached from the edges
        const seen = new Uint8Array(n)
        const queue = new Int32Array(n)
        let head = 0
        let tail = 0
        const push = (p: number) => {
          if (!seen[p] && bg[p] > 0) {
            seen[p] = 1
            queue[tail++] = p
          }
        }
        for (let x = 0; x < w; x++) {
          push(x)
          push((h - 1) * w + x)
        }
        for (let y = 0; y < h; y++) {
          push(y * w)
          push(y * w + w - 1)
        }
        while (head < tail) {
          const p = queue[head++]
          const x = p % w
          if (x > 0) push(p - 1)
          if (x < w - 1) push(p + 1)
          if (p >= w) push(p - w)
          if (p < n - w) push(p + w)
        }
        for (let p = 0; p < n; p++) if (!seen[p]) bg[p] = 0
      }
      const keep = o.mode === 'background'
      if (keep && o.cleanEdges) cleanEdges(data, w, h, bg, key)
      for (let p = 0, i = 0; p < n; p++, i += 4) {
        const f = keep ? 1 - bg[p] : bg[p]
        if (f < 1) data[i + 3] = Math.round(data[i + 3] * f)
      }
    }
  }

  if (opacity < 1) for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * opacity)
  return o.mode !== 'off' || opacity < 1 ? key : null
}

/**
 * Anti-aliased edges are a mix of the subject and the background colour, which
 * leaves a pale halo once the background is gone. For each pixel next to the
 * background, take the strongest nearby subject colour, work out how much of
 * that colour the pixel holds, and turn the rest into transparency.
 * Writes the new colours into `data` and the background share into `bg`.
 */
function cleanEdges(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bg: Float32Array,
  key: RGB,
): void {
  const R = 2
  const isBg = (p: number) => bg[p] >= 0.5
  const updates: [number, number, number, number, number][] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      if (isBg(p) && bg[p] >= 1) continue
      // Only pixels touching the background
      let near = false
      let best = -1
      let bestD = -1
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          const q = yy * w + xx
          if (isBg(q)) {
            near = true
            continue
          }
          const j = q * 4
          const d =
            (data[j] - key[0]) ** 2 + (data[j + 1] - key[1]) ** 2 + (data[j + 2] - key[2]) ** 2
          if (d > bestD) {
            bestD = d
            best = q
          }
        }
      }
      if (!near || best < 0 || bestD < 100) continue
      const i = p * 4
      const j = best * 4
      // Share of the subject colour in this pixel: project it onto key -> subject
      let dot = 0
      for (let c = 0; c < 3; c++) dot += (data[i + c] - key[c]) * (data[j + c] - key[c])
      const a = Math.max(0, Math.min(1, dot / bestD))
      if (a >= 0.98) continue
      if (a <= 0.02) {
        updates.push([p, data[i], data[i + 1], data[i + 2], 1])
        continue
      }
      const un = [0, 1, 2].map((c) =>
        Math.max(0, Math.min(255, Math.round((data[i + c] - (1 - a) * key[c]) / a))),
      )
      updates.push([p, un[0], un[1], un[2], 1 - a])
    }
  // Apply after the scan so each pixel is judged on the original colours
  for (const [p, r, g, b, share] of updates) {
    const i = p * 4
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
    bg[p] = share
  }
}
