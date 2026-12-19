/** WAV files, written in JavaScript (no ffmpeg needed). Pure functions. */
import { AudioEditError, clipLength, type Clip } from './clip'

/** 16 and 24 are whole numbers (with dither when asked); 32 is floating point */
export type WavDepth = 16 | 24 | 32

/** RIFF sizes are 32-bit, so a WAV file can't pass 4 GiB */
const MAX_RIFF = 0xffffffff

/** Frames written per piece of the Blob, so no big buffer is made besides the output */
const CHUNK_FRAMES = 65536

/** Speaker positions for each channel count (WAVE_FORMAT_EXTENSIBLE), as ffmpeg picks them */
const CHANNEL_MASKS: Record<number, number> = {
  1: 0x4,
  2: 0x3,
  3: 0x7,
  4: 0x33,
  5: 0x37,
  6: 0x3f,
  7: 0x70f,
  8: 0x63f,
}

/** Size of the header encodeWav writes for these settings, in bytes */
export function wavHeaderSize(channels: number, depth: WavDepth): number {
  const extensible = channels > 2
  const fmt = extensible ? 40 : depth === 32 ? 18 : 16
  const fact = depth === 32 ? 12 : 0
  return 12 + 8 + fmt + fact + 8
}

function header(channels: number, frames: number, rate: number, depth: WavDepth): ArrayBuffer {
  const size = wavHeaderSize(channels, depth)
  const bytes = depth / 8
  const dataBytes = frames * channels * bytes
  const extensible = channels > 2
  const float = depth === 32
  const buf = new ArrayBuffer(size)
  const v = new DataView(buf)
  let p = 0
  const tag = (s: string) => {
    for (let i = 0; i < 4; i++) v.setUint8(p++, s.charCodeAt(i))
  }
  const u32 = (n: number) => {
    v.setUint32(p, n, true)
    p += 4
  }
  const u16 = (n: number) => {
    v.setUint16(p, n, true)
    p += 2
  }
  tag('RIFF')
  u32(size - 8 + dataBytes)
  tag('WAVE')
  tag('fmt ')
  u32(extensible ? 40 : float ? 18 : 16)
  u16(extensible ? 0xfffe : float ? 3 : 1)
  u16(channels)
  u32(rate)
  u32(rate * channels * bytes)
  u16(channels * bytes)
  u16(depth)
  if (extensible) {
    u16(22)
    u16(depth) // valid bits
    u32(CHANNEL_MASKS[channels] ?? 0)
    // Sub-format GUID: 0000000x-0000-0010-8000-00aa00389b71 (1 = PCM, 3 = float)
    u32(float ? 3 : 1)
    u16(0x0000)
    u16(0x0010)
    for (const b of [0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71]) v.setUint8(p++, b)
  } else if (float) {
    u16(0) // cbSize
  }
  if (float) {
    // Formats other than plain PCM should say how many frames they hold
    tag('fact')
    u32(4)
    u32(frames)
  }
  tag('data')
  u32(dataBytes)
  return buf
}

/**
 * The WAV file for a clip. 16 and 24 bits are rounded (with TPDF dither when
 * `dither`) and clipped to their range; 32 bits are floats, kept as they are
 * (so sound louder than full scale isn't cut off). Throws AudioEditError when
 * the file would be over 4 GB.
 */
export function encodeWav(c: Clip, depth: WavDepth, dither: boolean): Blob {
  const n = c.channels.length
  const frames = clipLength(c)
  const bytes = depth / 8
  const dataBytes = frames * n * bytes
  if (wavHeaderSize(n, depth) - 8 + dataBytes > MAX_RIFF)
    throw new AudioEditError(
      "This would make a WAV file over 4 GB, which WAV can't hold. Save a shorter part, a lower bit depth, or use FLAC.",
    )
  const parts: BlobPart[] = [header(n, frames, c.sampleRate, depth)]
  const scale = depth === 16 ? 32768 : 8388608
  const max = scale - 1
  const min = -scale
  // xorshift32: fast, and good enough for dither noise
  let seed = 0x9e3779b9
  const rand = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
  for (let start = 0; start < frames; start += CHUNK_FRAMES) {
    const count = Math.min(CHUNK_FRAMES, frames - start)
    const buf = new ArrayBuffer(count * n * bytes)
    if (depth === 32) {
      const out = new Float32Array(buf)
      for (let ch = 0; ch < n; ch++) {
        const src = c.channels[ch]
        for (let i = 0, o = ch; i < count; i++, o += n) {
          const x = src[start + i]
          out[o] = x === x ? x : 0 // NaN → 0
        }
      }
    } else if (depth === 16) {
      const out = new Int16Array(buf)
      for (let ch = 0; ch < n; ch++) {
        const src = c.channels[ch]
        for (let i = 0, o = ch; i < count; i++, o += n) {
          let x = src[start + i] * scale
          if (dither) x += rand() - rand()
          let s = Math.round(x)
          if (s > max) s = max
          else if (s < min) s = min
          else if (s !== s) s = 0
          out[o] = s
        }
      }
    } else {
      const out = new Uint8Array(buf)
      for (let ch = 0; ch < n; ch++) {
        const src = c.channels[ch]
        for (let i = 0, o = ch * 3; i < count; i++, o += n * 3) {
          let x = src[start + i] * scale
          if (dither) x += rand() - rand()
          let s = Math.round(x)
          if (s > max) s = max
          else if (s < min) s = min
          else if (s !== s) s = 0
          out[o] = s & 0xff
          out[o + 1] = (s >> 8) & 0xff
          out[o + 2] = (s >> 16) & 0xff
        }
      }
    }
    parts.push(buf)
  }
  return new Blob(parts, { type: 'audio/wav' })
}

/** Channels interleaved as 32-bit floats (L R L R …), clipped to ±1: what ffmpeg reads as f32le */
export function interleave(c: Clip): Float32Array {
  const n = c.channels.length
  const frames = clipLength(c)
  const out = new Float32Array(frames * n)
  for (let ch = 0; ch < n; ch++) {
    const src = c.channels[ch]
    for (let i = 0, o = ch; i < frames; i++, o += n) {
      const x = src[i]
      out[o] = x > 1 ? 1 : x < -1 ? -1 : x === x ? x : 0
    }
  }
  return out
}

/** The opposite of interleave: raw f32le samples back into channels (a partial last frame is dropped) */
export function deinterleave(data: Float32Array, channels: number): Float32Array[] {
  const frames = Math.floor(data.length / channels)
  const out = Array.from({ length: channels }, () => new Float32Array(frames))
  for (let ch = 0; ch < channels; ch++) {
    const dst = out[ch]
    for (let i = 0, o = ch; i < frames; i++, o += channels) dst[i] = data[o]
  }
  return out
}
