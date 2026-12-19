/**
 * Effects that need ffmpeg's filters: speed, pitch and noise reduction. The
 * clip goes in and comes out as raw 32-bit float samples, so nothing is lost.
 *
 * The bundled ffmpeg (5.1) has no rubberband filter, so pitch is changed by
 * playing faster or slower (asetrate) and putting the speed back with atempo.
 */
import { AudioEditError, clipLength, makeClip, MAX_SAMPLES, type Clip } from './clip'
import type { ExportProgress } from './exporter'
import { asFloats, rawFile, runFfmpeg } from './io-ffmpeg'
import { deinterleave } from './wav'

export interface TimePitch {
  /** Playback speed with the pitch kept, 0.25..4 (1 = unchanged) */
  tempo: number
  /** Semitones up (+) or down (-), length kept, -12..12 */
  semitones: number
}

/** A number for a filter: short, no exponent */
function num(x: number): string {
  return String(Number(x.toFixed(6)))
}

/**
 * atempo stages for a speed factor: each between 0.5 and 2, where atempo
 * sounds best (ffmpeg allows up to 100, but one big step sounds worse).
 */
export function atempoChain(factor: number): string[] {
  const stages: string[] = []
  let f = factor
  while (f > 2 + 1e-9) {
    stages.push('atempo=2')
    f /= 2
  }
  while (f < 0.5 - 1e-9) {
    stages.push('atempo=0.5')
    f /= 0.5
  }
  if (Math.abs(f - 1) > 1e-6) stages.push(`atempo=${num(f)}`)
  return stages
}

/** ffmpeg -af filter text for a tempo and pitch change, or null when nothing changes */
export function timePitchFilter(o: TimePitch, sampleRate: number): string | null {
  const tempo = Math.min(4, Math.max(0.25, Number.isFinite(o.tempo) ? o.tempo : 1))
  const semis = Math.min(12, Math.max(-12, Number.isFinite(o.semitones) ? o.semitones : 0))
  const parts: string[] = []
  let speed = tempo
  if (Math.abs(semis) > 1e-6) {
    // Play at a different rate (pitch and speed change together), back to the clip's rate,
    // then undo the speed change in the same atempo chain as the tempo
    const rate = Math.round(sampleRate * 2 ** (semis / 12))
    parts.push(`asetrate=${rate}`, `aresample=${sampleRate}`)
    speed = tempo / (rate / sampleRate)
  }
  parts.push(...atempoChain(speed))
  return parts.length ? parts.join(',') : null
}

/**
 * How much faster a filter plays the clip: its atempo factors times any
 * asetrate change. Output length = input length / this.
 */
export function filterSpeed(filter: string, sampleRate: number): number {
  let speed = 1
  for (const m of filter.matchAll(/atempo=(?:tempo=)?([\d.]+)/g)) speed *= Number(m[1]) || 1
  for (const m of filter.matchAll(/asetrate=(?:r=|sample_rate=)?(\d+)/g))
    speed *= (Number(m[1]) || sampleRate) / sampleRate
  return speed
}

/**
 * Samples the filter delays its output by. afftdn works on overlapping
 * windows and lags by 2 × floor(rate / 80) samples (measured on ffmpeg 5.1
 * and 6.1); runFilter takes this off so the sound stays in place.
 */
export function filterLatency(filter: string, sampleRate: number): number {
  const count = filter.match(/afftdn/g)?.length ?? 0
  return count * 2 * Math.floor(sampleRate / 80)
}

/** afftdn settings for each strength: reduction in dB, and noise floor above the measured one */
const DENOISE = {
  1: { nr: 12, above: 6, nf: -50 },
  2: { nr: 24, above: 6, nf: -45 },
  3: { nr: 40, above: 9, nf: -40 },
} as const

/**
 * Noise reduction strength 1..3 (light, medium, strong) as an ffmpeg filter.
 * With `floorDb` (from noiseProfile) the noise floor is set from the clip,
 * which works much better than the fixed defaults; without it, afftdn
 * tracks the noise itself. denoiseClip does all this and also lets afftdn
 * learn the noise from the quietest part first: use that when you can.
 */
export function denoiseFilter(strength: 1 | 2 | 3, floorDb?: number): string {
  const s = DENOISE[strength] ?? DENOISE[2]
  if (floorDb === undefined || !Number.isFinite(floorDb)) return `afftdn=nr=${s.nr}:nf=${s.nf}:tn=1`
  // afftdn takes -80..-20; above -25 it would be eating the sound itself
  const nf = Math.round(Math.min(-25, Math.max(-80, floorDb + s.above)))
  return `afftdn=nr=${s.nr}:nf=${nf}`
}

export interface NoiseProfile {
  /** Level of the quiet background, dBFS (10th percentile of 50 ms blocks) */
  floorDb: number
  /** The quietest stretch, in samples, to learn the noise from */
  quietStart: number
  quietLength: number
}

/** How loud the background is, and where the quietest half second is */
export function noiseProfile(c: Clip): NoiseProfile {
  const n = clipLength(c)
  const block = Math.max(1, Math.round(c.sampleRate * 0.05))
  const blocks = Math.floor(n / block)
  if (blocks < 1) return { floorDb: -90, quietStart: 0, quietLength: n }
  const power = new Float64Array(blocks)
  for (const ch of c.channels)
    for (let b = 0; b < blocks; b++) {
      let s = 0
      for (let i = b * block, end = i + block; i < end; i++) s += ch[i] * ch[i]
      power[b] += s / block / c.channels.length
    }
  const sorted = Float64Array.from(power).sort()
  const floor = sorted[Math.floor((blocks - 1) * 0.1)]
  // Quietest run of 10 blocks (half a second), or the whole clip when shorter
  const run = Math.min(10, blocks)
  let sum = 0
  for (let b = 0; b < run; b++) sum += power[b]
  let best = sum
  let at = 0
  for (let b = run; b < blocks; b++) {
    sum += power[b] - power[b - run]
    if (sum < best) {
      best = sum
      at = b - run + 1
    }
  }
  return {
    floorDb: 10 * Math.log10(floor + 1e-12),
    quietStart: at * block,
    quietLength: run * block,
  }
}

/** Run an ffmpeg audio filter over a clip. Throws AudioEditError or CancelledError. */
export async function runFilter(
  clip: Clip,
  filter: string,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Clip> {
  return runRaw(clip, null, filter, onProgress, signal)
}

/**
 * Reduce steady background noise (hiss, hum, fans). afftdn first listens to
 * the quietest half second of `noiseFrom` (the whole clip, when `clip` is a
 * selection) to learn what the noise sounds like, then takes it out of `clip`.
 * The result has the same length.
 */
export async function denoiseClip(
  clip: Clip,
  strength: 1 | 2 | 3,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  noiseFrom: Clip = clip,
): Promise<Clip> {
  const profile = noiseProfile(noiseFrom)
  const lead = makeClip(
    noiseFrom.channels.map((ch) =>
      ch.subarray(profile.quietStart, profile.quietStart + profile.quietLength),
    ),
    noiseFrom.sampleRate,
  )
  return runRaw(clip, lead, denoiseFilter(strength, profile.floorDb), onProgress, signal)
}

/**
 * The work behind runFilter: `lead` (when given) is played first for afftdn
 * to learn the noise from and is cut off again, like the filter's delay.
 */
async function runRaw(
  clip: Clip,
  lead: Clip | null,
  filter: string,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Clip> {
  const { sampleRate: rate } = clip
  const channels = clip.channels.length
  const n = clipLength(clip)
  if (!n) return clip
  const learn = lead && lead.channels.length === channels && clipLength(lead) > 0 ? lead : null
  const leadLength = learn ? clipLength(learn) : 0
  // Rounded, so a pitch change alone (asetrate then atempo back) keeps the length exactly
  const speed = Number(filterSpeed(filter, rate).toFixed(5))
  const outFrames = Math.round(n / speed)
  if (outFrames * channels > MAX_SAMPLES)
    throw new AudioEditError(
      'The result would be too long to edit here. Select a shorter part, or pick a faster speed.',
    )

  // The lead (if any) then the clip, interleaved and clipped like any export
  const input = new Float32Array((leadLength + n) * channels)
  const put = (c: Clip, from: number) => {
    for (let ch = 0; ch < channels; ch++) {
      const src = c.channels[ch]
      const len = src.length
      for (let i = 0, o = from * channels + ch; i < len; i++, o += channels) {
        const x = src[i]
        input[o] = x > 1 ? 1 : x < -1 ? -1 : x === x ? x : 0
      }
    }
  }
  if (learn) put(learn, 0)
  put(clip, leadLength)

  const delay = filterLatency(filter, rate)
  const steps: string[] = []
  if (learn) {
    const stop = Math.max(0.01, leadLength / rate - 0.01)
    steps.push(`asendcmd=c='0 afftdn sn start; ${num(stop)} afftdn sn stop'`)
  }
  // Speed and pitch changes (atempo) drop the last few milliseconds, so they get a little
  // silence to chew on, and the result is cut to the exact length
  const stretch = /atempo|asetrate/.test(filter)
  const pad = delay + (stretch ? Math.round(rate / 4) : 0)
  if (pad) steps.push(`apad=pad_len=${pad}`)
  steps.push(filter)
  if (delay || leadLength) steps.push(`atrim=start_sample=${delay + leadLength}`)
  if (stretch) steps.push(`atrim=end_sample=${outFrames}`)

  const { data } = await runFfmpeg(
    {
      mount: [rawFile(input)],
      args: () => [
        '-f',
        'f32le',
        '-ar',
        String(rate),
        '-ac',
        String(channels),
        '-i',
        '/in/in.raw',
        '-af',
        steps.join(','),
        '-f',
        'f32le',
        '-acodec',
        'pcm_f32le',
        '-ar',
        String(rate),
        '-ac',
        String(channels),
        '/out.raw',
      ],
      output: '/out.raw',
      duration: (leadLength + n) / rate / speed,
    },
    onProgress,
    signal,
  )
  const out = deinterleave(asFloats(data), channels)
  if (!out[0].length) throw new AudioEditError("The sound couldn't be processed. Try again.")
  // Filters this module knows give an exact length back (it may be a sample or two off)
  if ((stretch || delay) && out[0].length !== outFrames)
    return makeClip(
      out.map((ch) => fit(ch, outFrames)),
      rate,
    )
  return makeClip(out, rate)
}

/** The samples cut or padded with silence to `n` */
function fit(ch: Float32Array, n: number): Float32Array {
  if (ch.length >= n) return ch.slice(0, n)
  const out = new Float32Array(n)
  out.set(ch)
  return out
}
