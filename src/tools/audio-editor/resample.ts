/** Changing a clip's sample rate with the browser's own resampler */
import { AudioEditError, clipLength, makeClip, type Clip } from './lib/clip'

/** `c` at `rate` samples per second (the same clip when it already is) */
export async function resampleClip(c: Clip, rate: number): Promise<Clip> {
  if (c.sampleRate === rate) return c
  const n = clipLength(c)
  const length = Math.max(1, Math.round((n * rate) / c.sampleRate))
  let ctx: OfflineAudioContext
  try {
    ctx = new OfflineAudioContext(c.channels.length, length, rate)
  } catch {
    throw new AudioEditError(
      `This browser can't change sound from ${c.sampleRate} Hz to ${rate} Hz. Export the sound you're adding at ${rate} Hz first, then add it again.`,
    )
  }
  const buffer = ctx.createBuffer(c.channels.length, Math.max(1, n), c.sampleRate)
  c.channels.forEach((ch, i) => buffer.copyToChannel(ch as Float32Array<ArrayBuffer>, i))
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  source.start()
  const out = await ctx.startRendering()
  return makeClip(
    Array.from({ length: out.numberOfChannels }, (_, i) => out.getChannelData(i)),
    rate,
  )
}
