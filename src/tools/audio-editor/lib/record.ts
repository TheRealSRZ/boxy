// @ts-nocheck -- placeholder until this module is built; delete this line then
/** Recording from the microphone */
import type { Clip } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface Recording {
  /** Seconds recorded so far */
  elapsed(): number
  /** Current input level 0..1, for a meter */
  level(): number
  /** Finish and get the sound */
  stop(): Promise<Clip>
  /** Throw it away */
  cancel(): void
}

/**
 * Ask for the microphone and start recording. Throws AudioEditError with a
 * sentence for people when there's no microphone or permission is refused.
 */
export async function startRecording(): Promise<Recording> {
  return todo()
}

export function canRecord(): boolean {
  return todo()
}
