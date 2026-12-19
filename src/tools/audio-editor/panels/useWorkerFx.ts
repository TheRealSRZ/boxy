import { fxArgs } from '../fxSettings'
import { runFx, type FxOp } from '../workerFx'
import type { PanelProps } from './types'

/** Apply or preview an effect that runs in the effects worker */
export function useWorkerFx({ editor, fx }: PanelProps) {
  return {
    apply: (key: string, label: string, op: FxOp, extra?: Partial<ReturnType<typeof fxArgs>>) =>
      editor.applyFx(key, label, async (c, span, rc) => {
        const r = await runFx(c, span, op, { ...fxArgs(fx), ...extra }, rc.signal)
        return r.clip!
      }),
    preview: (key: string, label: string, op: FxOp, extra?: Partial<ReturnType<typeof fxArgs>>) =>
      editor.preview(key, label, async (slice, rc) => {
        const r = await runFx(slice, null, op, { ...fxArgs(fx), ...extra }, rc.signal)
        return r.clip!
      }),
  }
}
