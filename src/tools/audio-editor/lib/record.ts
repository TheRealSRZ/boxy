/**
 * Recording from the microphone. The sound is captured as it is (no echo
 * cancelling, noise suppression or automatic volume) by a small AudioWorklet,
 * at the microphone's own rate, so nothing is lost to compression. Browsers
 * without AudioWorklet record with MediaRecorder instead (compressed, then
 * decoded at stop).
 */
import { AudioEditError, makeClip, MAX_SAMPLES, type Clip } from './clip'

export interface Recording {
  /** Seconds recorded so far */
  elapsed(): number
  /**
   * Current input level 0..1, for a meter: the RMS level on a decibel scale,
   * where 0 is -60 dBFS or quieter and 1 is full scale
   */
  level(): number
  /** Finish and get the sound */
  stop(): Promise<Clip>
  /** Throw it away */
  cancel(): void
}

/** The worklet: collects each channel in blocks of 4096 frames and posts them */
const WORKLET = `
class BoxyRecorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.size = 4096
    this.parts = null
    this.fill = 0
    this.on = true
    this.port.onmessage = (e) => {
      if (e.data === 'flush') { this.flush(); this.port.postMessage('done') }
      if (e.data === 'stop') this.on = false
    }
  }
  flush() {
    if (!this.parts || !this.fill) return
    const out = this.parts.map((p) => p.slice(0, this.fill))
    this.port.postMessage(out, out.map((p) => p.buffer))
    this.fill = 0
  }
  process(inputs) {
    const input = inputs[0]
    if (!this.on) return false
    if (!input || !input.length) return true
    if (!this.parts || this.parts.length !== input.length)
      this.parts = input.map(() => new Float32Array(this.size))
    const n = input[0].length
    for (let c = 0; c < input.length; c++) this.parts[c].set(input[c], this.fill)
    this.fill += n
    if (this.fill + 128 > this.size) this.flush()
    return true
  }
}
registerProcessor('boxy-recorder', BoxyRecorder)
`

export function canRecord(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof AudioContext !== 'undefined' &&
    (typeof AudioWorkletNode !== 'undefined' || typeof MediaRecorder !== 'undefined')
  )
}

/** getUserMedia's errors as sentences for people */
function micError(e: unknown): AudioEditError {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return new AudioEditError(
      "Boxy wasn't allowed to use the microphone. Allow it in the browser's address bar, then try again.",
    )
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return new AudioEditError(
      'No microphone was found. Plug one in (or turn it on in your system settings), then try again.',
    )
  if (name === 'NotReadableError' || name === 'AbortError')
    return new AudioEditError(
      'The microphone is busy or not working. Close other apps that use it, then try again.',
    )
  return new AudioEditError(
    "The microphone couldn't be started. Check it's connected, then try again.",
  )
}

/**
 * Ask for the microphone and start recording. Throws AudioEditError with a
 * sentence for people when there's no microphone or permission is refused.
 */
export async function startRecording(): Promise<Recording> {
  if (!canRecord())
    throw new AudioEditError(
      "This browser can't record sound. Try Chrome, Edge, Firefox or Safari.",
    )
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (e) {
    throw micError(e)
  }
  const ctx = new AudioContext()
  const release = () => {
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close().catch(() => {})
  }
  try {
    await ctx.resume().catch(() => {})
    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    source.connect(analyser)
    const meter = new Float32Array(analyser.fftSize)
    const level = () => {
      analyser.getFloatTimeDomainData(meter)
      let sum = 0
      for (let i = 0; i < meter.length; i++) sum += meter[i] * meter[i]
      const db = 10 * Math.log10(sum / meter.length + 1e-12)
      return Math.min(1, Math.max(0, (db + 60) / 60))
    }
    if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet) {
      try {
        return await workletRecording(ctx, stream, source, level, release)
      } catch (e) {
        if (typeof MediaRecorder === 'undefined') throw e
        console.warn("The recorder worklet couldn't start; using MediaRecorder", e)
      }
    }
    return mediaRecorderRecording(stream, level, release)
  } catch (e) {
    release()
    throw e instanceof AudioEditError ? e : micError(e)
  }
}

async function workletRecording(
  ctx: AudioContext,
  stream: MediaStream,
  source: MediaStreamAudioSourceNode,
  level: () => number,
  release: () => void,
): Promise<Recording> {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  try {
    await ctx.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const settings = stream.getAudioTracks()[0]?.getSettings() ?? {}
  const channels = Math.min(2, Math.max(1, settings.channelCount ?? 1))
  const node = new AudioWorkletNode(ctx, 'boxy-recorder', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: channels,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
  })
  // Connected to the speakers through a silent gain, so the browser keeps it running
  const mute = ctx.createGain()
  mute.gain.value = 0
  source.connect(node)
  node.connect(mute)
  mute.connect(ctx.destination)

  const rate = ctx.sampleRate
  const max = Math.floor(MAX_SAMPLES / channels)
  const parts: Float32Array[][] = []
  let frames = 0
  let finished = false
  node.port.onmessage = (e: MessageEvent<Float32Array[] | 'done'>) => {
    if (e.data === 'done' || finished) return
    const block = e.data
    // Past the limit the rest is dropped (the page can stop when elapsed stops growing)
    const room = max - frames
    if (room <= 0) return
    const take = Math.min(room, block[0].length)
    parts.push(take === block[0].length ? block : block.map((b) => b.subarray(0, take)))
    frames += take
  }

  const end = () => {
    finished = true
    node.port.onmessage = null
    source.disconnect()
    node.disconnect()
    release()
  }
  return {
    elapsed: () => frames / rate,
    level,
    async stop() {
      // Collect what's still in the worklet before closing
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 500)
        node.port.addEventListener('message', (e) => {
          if (e.data === 'done') {
            clearTimeout(timer)
            resolve()
          }
        })
        node.port.start()
        node.port.postMessage('flush')
      })
      node.port.postMessage('stop')
      end()
      if (!frames)
        throw new AudioEditError('Nothing was recorded. Check the microphone, then try again.')
      // The worklet gives as many channels as asked for; join the blocks
      const out = Array.from({ length: channels }, () => new Float32Array(frames))
      let pos = 0
      for (const block of parts) {
        for (let c = 0; c < channels; c++) out[c].set(block[Math.min(c, block.length - 1)], pos)
        pos += block[0].length
      }
      parts.length = 0
      return makeClip(out, rate)
    },
    cancel() {
      node.port.postMessage('stop')
      end()
      parts.length = 0
    },
  }
}

function mediaRecorderRecording(
  stream: MediaStream,
  level: () => number,
  release: () => void,
): Recording {
  const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find(
    (t) => MediaRecorder.isTypeSupported(t),
  )
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const started = performance.now()
  let stoppedAt = 0
  recorder.start(1000)
  return {
    elapsed: () => ((stoppedAt || performance.now()) - started) / 1000,
    level,
    async stop() {
      const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
      stoppedAt = performance.now()
      if (recorder.state !== 'inactive') recorder.stop()
      await done
      release()
      const blob = new Blob(chunks, { type: recorder.mimeType })
      if (!blob.size)
        throw new AudioEditError('Nothing was recorded. Check the microphone, then try again.')
      try {
        // Decoded at 48 kHz, the rate browsers record Opus at
        const decoder = new OfflineAudioContext(1, 1, 48000)
        const buffer = await decoder.decodeAudioData(await blob.arrayBuffer())
        if (buffer.length * buffer.numberOfChannels > MAX_SAMPLES)
          throw new AudioEditError(
            'This recording is too long to edit here. Record a shorter part.',
          )
        const channels: Float32Array[] = []
        for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c))
        return makeClip(channels, buffer.sampleRate)
      } catch (e) {
        if (e instanceof AudioEditError) throw e
        throw new AudioEditError("The recording couldn't be read back. Try recording again.")
      }
    },
    cancel() {
      stoppedAt = performance.now()
      if (recorder.state !== 'inactive') recorder.stop()
      chunks.length = 0
      release()
    },
  }
}
