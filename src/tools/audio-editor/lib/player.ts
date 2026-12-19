// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Plays a Clip through Web Audio, from any point, with optional looping */
import type { Clip } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface PlayOptions {
  /** Sample to start from */
  from: number
  /** Sample to stop at (default: the end) */
  to?: number
  /** Loop between from and to */
  loop?: boolean
}

export class Player {
  /** Called whenever playback starts or stops (including reaching the end) */
  onChange: ((playing: boolean) => void) | null = null

  /** Use this clip from now on (stops playback) */
  setClip(clip: Clip): void {
    void clip
    todo()
  }

  play(o: PlayOptions): void {
    void o
    todo()
  }

  /** Stop and remember where (position() keeps returning it) */
  pause(): void {
    todo()
  }

  get playing(): boolean {
    return todo()
  }

  /** The sample being heard now, in the clip set with setClip */
  position(): number {
    return todo()
  }

  /** Play another clip once (to hear an effect before applying it); position() follows it, offset by `offset` */
  preview(clip: Clip, offset: number): void {
    void clip
    void offset
    todo()
  }

  /** 0..1 */
  setVolume(v: number): void {
    void v
    todo()
  }

  dispose(): void {
    todo()
  }
}
