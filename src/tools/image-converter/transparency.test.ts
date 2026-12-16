import { describe, expect, it } from 'vitest'
import {
  applyTransparency,
  edgeColor,
  hexToRgb,
  rgbToHex,
  type TransparencyOptions,
} from './transparency'

const base: TransparencyOptions = {
  mode: 'background',
  keyAuto: true,
  keyColor: '#ffffff',
  tolerance: 10,
  softness: 0,
  connectedOnly: true,
  cleanEdges: false,
  opacity: 100,
}

/**
 * 5 x 5 white image with a red ring (x/y 1-3) around a white centre pixel:
 *   W W W W W
 *   W R R R W
 *   W R W R W
 *   W R R R W
 *   W W W W W
 */
function ring(): Uint8ClampedArray {
  const d = new Uint8ClampedArray(5 * 5 * 4).fill(255)
  for (let y = 1; y <= 3; y++)
    for (let x = 1; x <= 3; x++) {
      if (x === 2 && y === 2) continue
      const i = (y * 5 + x) * 4
      d[i + 1] = 0
      d[i + 2] = 0
    }
  return d
}
const alpha = (d: Uint8ClampedArray, x: number, y: number) => d[(y * 5 + x) * 4 + 3]

describe('colours', () => {
  it('converts hex and rgb', () => {
    expect(hexToRgb('#00ff80')).toEqual([0, 255, 128])
    expect(hexToRgb('nonsense')).toEqual([255, 255, 255])
    expect(rgbToHex([0, 255, 128])).toBe('#00ff80')
  })

  it('finds the most common edge colour', () => {
    expect(edgeColor(ring(), 5, 5)).toEqual([255, 255, 255])
  })
})

describe('applyTransparency', () => {
  it('removes the background but keeps the same colour inside the subject', () => {
    const d = ring()
    expect(applyTransparency(d, 5, 5, base)).toEqual([255, 255, 255])
    expect(alpha(d, 0, 0)).toBe(0)
    expect(alpha(d, 1, 1)).toBe(255) // red ring stays
    expect(alpha(d, 2, 2)).toBe(255) // white centre isn't touching the edges
  })

  it('removes the colour everywhere when not limited to the edges', () => {
    const d = ring()
    applyTransparency(d, 5, 5, { ...base, connectedOnly: false })
    expect(alpha(d, 2, 2)).toBe(0)
    expect(alpha(d, 1, 1)).toBe(255)
  })

  it('keeps only the background in foreground mode', () => {
    const d = ring()
    applyTransparency(d, 5, 5, { ...base, mode: 'foreground' })
    expect(alpha(d, 0, 0)).toBe(255)
    expect(alpha(d, 1, 1)).toBe(0)
    expect(alpha(d, 2, 2)).toBe(0) // enclosed white counts as foreground
  })

  it('uses a chosen colour instead of the edges', () => {
    const d = ring()
    applyTransparency(d, 5, 5, {
      ...base,
      keyAuto: false,
      keyColor: '#ff0000',
      connectedOnly: false,
    })
    expect(alpha(d, 1, 1)).toBe(0)
    expect(alpha(d, 0, 0)).toBe(255)
  })

  it('fades colours in the soft range', () => {
    // one pixel: 50% red over white = (255, 128, 128)
    const d = new Uint8ClampedArray([255, 128, 128, 255])
    const dist = Math.hypot(0, 127, 127) / Math.sqrt(3 * 255 * 255) // about 41%
    applyTransparency(d, 1, 1, {
      ...base,
      keyAuto: false,
      tolerance: 0,
      softness: 100 * dist * 2, // halfway through the soft range
      connectedOnly: false,
    })
    expect(d[3]).toBeGreaterThan(120)
    expect(d[3]).toBeLessThan(136)
  })

  it('cleans a pale edge pixel into see-through subject colour', () => {
    // white | pink (red half-mixed with white) | red
    const row = () =>
      new Uint8ClampedArray([255, 255, 255, 255, 255, 128, 128, 255, 220, 30, 30, 255])
    const opts = { ...base, keyAuto: false, connectedOnly: false }
    const d = row()
    applyTransparency(d, 3, 1, { ...opts, cleanEdges: true })
    expect(d[3]).toBe(0) // white gone
    expect(d[7]).toBeGreaterThan(130) // pink: partly see-through…
    expect(d[7]).toBeLessThan(160)
    expect(d[5]).toBeLessThan(45) // …and red again, not pink
    expect(d[11]).toBe(255) // red stays solid
    const raw = row()
    applyTransparency(raw, 3, 1, { ...opts, cleanEdges: false })
    expect([raw[5], raw[7]]).toEqual([128, 255]) // without cleaning: solid pink
  })

  it('lowers the opacity of every pixel', () => {
    const d = ring()
    applyTransparency(d, 5, 5, { ...base, mode: 'off', opacity: 50 })
    expect(alpha(d, 0, 0)).toBe(128)
    expect(alpha(d, 1, 1)).toBe(128)
  })

  it('changes nothing when off', () => {
    const d = ring()
    expect(applyTransparency(d, 5, 5, { ...base, mode: 'off' })).toBeNull()
    expect(d).toEqual(ring())
  })

  it('ignores already transparent pixels when finding the edge colour', () => {
    const d = ring()
    for (let i = 3; i < d.length; i += 4) d[i] = 0
    expect(edgeColor(d, 5, 5)).toBeNull()
  })
})
