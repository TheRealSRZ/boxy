import { describe, expect, it } from 'vitest'
import { AudioEditError, makeClip, type Clip } from './clip'
import { deinterleave, encodeWav, interleave, wavHeaderSize } from './wav'

interface Parsed {
  format: number
  channels: number
  rate: number
  byteRate: number
  blockAlign: number
  bits: number
  subFormat?: number
  mask?: number
  factFrames?: number
  data: DataView
  riffSize: number
  fileSize: number
}

/** A small RIFF reader, independent of the writer */
async function parse(blob: Blob): Promise<Parsed> {
  const buf = await blob.arrayBuffer()
  const v = new DataView(buf)
  const tag = (p: number) => String.fromCharCode(...new Uint8Array(buf, p, 4))
  expect(tag(0)).toBe('RIFF')
  expect(tag(8)).toBe('WAVE')
  const out: Partial<Parsed> = { riffSize: v.getUint32(4, true), fileSize: buf.byteLength }
  let p = 12
  while (p + 8 <= buf.byteLength) {
    const id = tag(p)
    const size = v.getUint32(p + 4, true)
    const body = p + 8
    if (id === 'fmt ') {
      out.format = v.getUint16(body, true)
      out.channels = v.getUint16(body + 2, true)
      out.rate = v.getUint32(body + 4, true)
      out.byteRate = v.getUint32(body + 8, true)
      out.blockAlign = v.getUint16(body + 12, true)
      out.bits = v.getUint16(body + 14, true)
      if (out.format === 0xfffe) {
        expect(v.getUint16(body + 16, true)).toBe(22)
        out.mask = v.getUint32(body + 20, true)
        out.subFormat = v.getUint32(body + 24, true)
      }
    } else if (id === 'fact') {
      out.factFrames = v.getUint32(body, true)
    } else if (id === 'data') {
      out.data = new DataView(buf, body, size)
    }
    p = body + size + (size & 1)
  }
  return out as Parsed
}

function ramp(n: number, channels: number, rate = 44100): Clip {
  return makeClip(
    Array.from({ length: channels }, (_, ch) => {
      const a = new Float32Array(n)
      for (let i = 0; i < n; i++) a[i] = Math.sin((i + ch * 7) / 13) * 0.9
      return a
    }),
    rate,
  )
}

describe('encodeWav', () => {
  it('writes a 16-bit stereo PCM header with the right sizes', async () => {
    const c = ramp(1000, 2)
    const blob = encodeWav(c, 16, false)
    const w = await parse(blob)
    expect(w).toMatchObject({
      format: 1,
      channels: 2,
      rate: 44100,
      byteRate: 44100 * 4,
      blockAlign: 4,
      bits: 16,
    })
    expect(w.data.byteLength).toBe(4000)
    expect(w.riffSize).toBe(w.fileSize - 8)
    expect(w.fileSize).toBe(44 + 4000)
    expect(blob.type).toBe('audio/wav')
  })

  it('round-trips 16-bit samples within half a step', async () => {
    const c = ramp(5000, 2)
    const w = await parse(encodeWav(c, 16, false))
    for (let i = 0; i < 5000; i++)
      for (let ch = 0; ch < 2; ch++) {
        const s = w.data.getInt16((i * 2 + ch) * 2, true) / 32768
        expect(Math.abs(s - c.channels[ch][i])).toBeLessThanOrEqual(0.5 / 32768 + 1e-9)
      }
  })

  it('round-trips 24-bit samples within half a step', async () => {
    const c = ramp(3000, 1, 48000)
    const w = await parse(encodeWav(c, 24, false))
    expect(w).toMatchObject({ format: 1, channels: 1, bits: 24, blockAlign: 3, rate: 48000 })
    expect(w.data.byteLength).toBe(9000)
    for (let i = 0; i < 3000; i++) {
      const b0 = w.data.getUint8(i * 3)
      const b1 = w.data.getUint8(i * 3 + 1)
      const b2 = w.data.getInt8(i * 3 + 2)
      const s = (b2 * 65536 + b1 * 256 + b0) / 8388608
      expect(Math.abs(s - c.channels[0][i])).toBeLessThanOrEqual(0.5 / 8388608 + 1e-9)
    }
  })

  it('writes 32-bit float with a fact chunk, keeping values exactly', async () => {
    const c = makeClip([new Float32Array([0, 0.5, -0.25, 1.5, Number.NaN])], 8000)
    const w = await parse(encodeWav(c, 32, false))
    expect(w).toMatchObject({ format: 3, bits: 32, blockAlign: 4, factFrames: 5 })
    expect(w.fileSize).toBe(wavHeaderSize(1, 32) + 20)
    expect(w.riffSize).toBe(w.fileSize - 8)
    const got = [0, 1, 2, 3, 4].map((i) => w.data.getFloat32(i * 4, true))
    expect(got).toEqual([0, 0.5, -0.25, 1.5, 0])
  })

  it('uses WAVE_FORMAT_EXTENSIBLE for more than two channels', async () => {
    const pcm = await parse(encodeWav(ramp(10, 6), 24, false))
    expect(pcm).toMatchObject({ format: 0xfffe, subFormat: 1, mask: 0x3f, channels: 6, bits: 24 })
    expect(pcm.blockAlign).toBe(18)
    expect(pcm.data.byteLength).toBe(180)
    const float = await parse(encodeWav(ramp(10, 3), 32, false))
    expect(float).toMatchObject({ format: 0xfffe, subFormat: 3, factFrames: 10, mask: 0x7 })
    expect(float.riffSize).toBe(float.fileSize - 8)
  })

  it('clips to the range at 16 and 24 bits', async () => {
    const c = makeClip([new Float32Array([2, -2, 1, -1])], 8000)
    const w16 = await parse(encodeWav(c, 16, true))
    expect([0, 1, 2, 3].map((i) => w16.data.getInt16(i * 2, true))).toEqual([
      32767, -32768, 32767, -32768,
    ])
    const w24 = await parse(encodeWav(c, 24, false))
    const s24 = (i: number) =>
      w24.data.getInt8(i * 3 + 2) * 65536 +
      w24.data.getUint8(i * 3 + 1) * 256 +
      w24.data.getUint8(i * 3)
    expect([0, 1, 2, 3].map(s24)).toEqual([8388607, -8388608, 8388607, -8388608])
  })

  it('keeps dither within one step of plain rounding, and actually adds it', async () => {
    const c = ramp(20000, 1)
    const plain = await parse(encodeWav(c, 16, false))
    const dithered = await parse(encodeWav(c, 16, true))
    let changed = 0
    for (let i = 0; i < 20000; i++) {
      const a = plain.data.getInt16(i * 2, true)
      const b = dithered.data.getInt16(i * 2, true)
      expect(Math.abs(a - b)).toBeLessThanOrEqual(1)
      if (a !== b) changed++
    }
    expect(changed).toBeGreaterThan(2000)
    // Silence stays near silence
    const quiet = await parse(encodeWav(makeClip([new Float32Array(1000)], 8000), 16, true))
    for (let i = 0; i < 1000; i++)
      expect(Math.abs(quiet.data.getInt16(i * 2, true))).toBeLessThanOrEqual(1)
  })

  it('writes long clips in pieces with the right total size', async () => {
    const c = ramp(200_000, 2)
    const blob = encodeWav(c, 24, true)
    expect(blob.size).toBe(44 + 200_000 * 6)
  })

  it('refuses files over 4 GB', () => {
    // A fake clip: only the lengths are looked at before refusing
    const big = { length: 2 ** 30 } as unknown as Float32Array
    const c = { channels: [big, big], sampleRate: 48000 }
    expect(() => encodeWav(c, 16, false)).toThrow(AudioEditError)
  })
})

describe('interleave', () => {
  it('interleaves channels and clips to ±1', () => {
    const c = makeClip(
      [new Float32Array([0.1, 2, Number.NaN]), new Float32Array([-0.2, -3, 0.3])],
      8000,
    )
    expect(Array.from(interleave(c))).toEqual([
      Math.fround(0.1),
      Math.fround(-0.2),
      1,
      -1,
      0,
      Math.fround(0.3),
    ])
  })

  it('is undone by deinterleave', () => {
    const c = ramp(100, 3)
    const back = deinterleave(interleave(c), 3)
    expect(back.map((a) => Array.from(a))).toEqual(c.channels.map((a) => Array.from(a)))
    expect(deinterleave(new Float32Array(7), 2)[0].length).toBe(3)
  })
})
