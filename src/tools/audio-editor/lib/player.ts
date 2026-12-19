/** Plays a Clip through Web Audio, from any point, with optional looping */
import type { Clip } from './clip'

export interface PlayOptions {
  /** Sample to start from */
  from: number
  /** Sample to stop at (default: the end) */
  to?: number
  /** Loop between from and to */
  loop?: boolean
}

/** What is playing now, in samples of the clip being heard */
interface Run {
  /** context.currentTime when the first sample was scheduled */
  startedAt: number
  from: number
  to: number
  loop: boolean
  sampleRate: number
  /** Added to positions: 0 for the clip, the preview's place for a preview */
  offset: number
  /** Most position() may return (clip length, for a preview) */
  limit: number
}

export class Player {
  /** Called whenever playback starts or stops (including reaching the end) */
  onChange: ((playing: boolean) => void) | null = null

  private clip: Clip | null = null
  private ctx: AudioContext | null = null
  private gain: GainNode | null = null
  /** The clip as an AudioBuffer, made on first play and kept until setClip */
  private buffer: AudioBuffer | null = null
  private source: AudioBufferSourceNode | null = null
  private run: Run | null = null
  /** Bumped for every start and stop, so a stopped source's late `ended` is ignored */
  private token = 0
  /** Where position() stays while stopped */
  private stoppedAt = 0
  private volume = 1

  /** Use this clip from now on (stops playback) */
  setClip(clip: Clip): void {
    if (clip === this.clip) return
    this.halt(this.run ? this.position() : this.stoppedAt)
    this.clip = clip
    this.buffer = null
    this.stoppedAt = Math.min(this.stoppedAt, clip.channels[0]?.length ?? 0)
  }

  play(o: PlayOptions): void {
    const clip = this.clip
    if (!clip) return
    const n = clip.channels[0]?.length ?? 0
    if (!n) return
    let to = Math.max(0, Math.min(n, Math.round(o.to ?? n)))
    let from = Math.max(0, Math.min(n, Math.round(o.from)))
    if (to <= from) {
      // Playing from the very end starts again from the beginning
      if (o.to === undefined || o.loop) from = 0
      else return this.halt(from)
      if (to <= from) to = n
    }
    const ctx = this.context()
    this.buffer ??= toBuffer(ctx, clip)
    this.start(this.buffer, { from, to, loop: !!o.loop, offset: 0, limit: n })
  }

  /** Stop and remember where (position() keeps returning it) */
  pause(): void {
    if (this.run) this.halt(this.position())
  }

  get playing(): boolean {
    return this.run !== null
  }

  /** The sample being heard now, in the clip set with setClip */
  position(): number {
    const r = this.run
    const ctx = this.ctx
    if (!r || !ctx) return this.stoppedAt
    // What's heard lags what's scheduled by the output latency
    const latency = Math.min(0.5, (ctx.outputLatency || 0) + (ctx.baseLatency || 0))
    const elapsed = Math.max(0, ctx.currentTime - r.startedAt - latency) * r.sampleRate
    let p = r.from + elapsed
    if (r.loop) {
      const span = r.to - r.from
      p = r.from + (span > 0 ? elapsed % span : 0)
    } else if (p > r.to) p = r.to
    return Math.min(r.limit, Math.round(r.offset + p))
  }

  /** Play another clip once (to hear an effect before applying it); position() follows it, offset by `offset` */
  preview(clip: Clip, offset: number): void {
    const n = clip.channels[0]?.length ?? 0
    if (!n) return
    const ctx = this.context()
    const limit = this.clip?.channels[0]?.length ?? Infinity
    this.start(toBuffer(ctx, clip), { from: 0, to: n, loop: false, offset, limit })
  }

  /** 0..1 */
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1))
    if (this.gain && this.ctx)
      // A short glide, so dragging the slider doesn't click
      this.gain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015)
  }

  dispose(): void {
    this.stopSource()
    this.run = null
    this.onChange = null
    this.buffer = null
    this.clip = null
    void this.ctx?.close().catch(() => {})
    this.ctx = null
    this.gain = null
  }

  /** The audio context, made on first use (browsers allow sound only after a click or key) */
  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.gain = this.ctx.createGain()
      this.gain.gain.value = this.volume
      this.gain.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
    return this.ctx
  }

  private start(buffer: AudioBuffer, r: Omit<Run, 'startedAt' | 'sampleRate'>) {
    const ctx = this.ctx!
    this.stopSource()
    const token = ++this.token
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.connect(this.gain!)
    const rate = buffer.sampleRate
    if (r.loop) {
      src.loop = true
      src.loopStart = r.from / rate
      src.loopEnd = r.to / rate
      src.start(0, r.from / rate)
    } else {
      src.start(0, r.from / rate, (r.to - r.from) / rate)
    }
    src.onended = () => {
      // A newer start or stop has taken over: this one was stopped on purpose
      if (token !== this.token) return
      this.halt(Math.min(r.limit, r.offset + r.to))
    }
    this.source = src
    this.run = { ...r, startedAt: ctx.currentTime, sampleRate: rate }
    this.onChange?.(true)
  }

  /** Stop whatever plays, stay at `at`, and say so if something was playing */
  private halt(at: number) {
    const was = this.run !== null
    this.stopSource()
    this.run = null
    this.stoppedAt = Math.max(0, at)
    if (was) this.onChange?.(false)
  }

  private stopSource() {
    this.token++
    const src = this.source
    if (!src) return
    this.source = null
    src.onended = null
    try {
      src.stop()
    } catch {
      // Already stopped
    }
    src.disconnect()
  }
}

/** The clip copied into an AudioBuffer (the context resamples it if its rate differs) */
function toBuffer(ctx: BaseAudioContext, clip: Clip): AudioBuffer {
  const n = clip.channels[0].length
  const buf = ctx.createBuffer(clip.channels.length, n, clip.sampleRate)
  clip.channels.forEach((ch, i) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, i))
  return buf
}
