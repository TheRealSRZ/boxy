/**
 * Runs the slower JavaScript effects off the page's thread, so the page stays
 * responsive and Cancel can stop them (by ending the worker).
 */
import { AudioEditError, makeClip } from './lib/clip'
import { compress, echo, equalize, limit, noiseGate } from './lib/filters'
import { measureLoudness, normalizeLoudness } from './lib/loudness'
import type { FxRequest, FxResponse } from './workerFx'

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<FxRequest>) => void) | null
  postMessage: (msg: FxResponse, transfer?: Transferable[]) => void
}

scope.onmessage = (e) => {
  const { op, channels, sampleRate, span, args } = e.data
  try {
    const clip = makeClip(channels, sampleRate)
    if (op === 'measureLoudness') {
      scope.postMessage({ ok: true, report: measureLoudness(clip, span) })
      return
    }
    let out
    let extra: Partial<Extract<FxResponse, { ok: true }>> = {}
    switch (op) {
      case 'normalizeLoudness': {
        const r = normalizeLoudness(clip, span, args.targetLufs, args.ceilingDb)
        out = r.clip
        extra = { gainDb: r.gainDb, limited: r.limited }
        break
      }
      case 'equalize':
        out = equalize(clip, span, args.eq)
        break
      case 'compress':
        out = compress(clip, span, args.compressor)
        break
      case 'limit':
        out = limit(clip, span, args.ceilingDb)
        break
      case 'noiseGate':
        out = noiseGate(clip, span, args.gate)
        break
      case 'echo':
        out = echo(clip, span, args.echo)
        break
    }
    // Everything here is the worker's own copy, so it can all be handed back without copying
    const back = out.channels.slice()
    const buffers = [...new Set(back.map((ch) => ch.buffer as ArrayBuffer))]
    scope.postMessage({ ok: true, channels: back, sampleRate: out.sampleRate, ...extra }, buffers)
  } catch (err) {
    console.error(err)
    scope.postMessage({
      ok: false,
      message: err instanceof Error ? err.message : String(err),
      fixable: err instanceof AudioEditError,
    })
  }
}
