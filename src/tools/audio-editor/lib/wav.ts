// @ts-nocheck -- placeholder until this module is built; delete this line then
/** WAV files, written in JavaScript (no ffmpeg needed). Pure functions. */
import type { Clip } from './clip'

const todo = (): never => {
  throw new Error('Not built yet')
}

/** 16 and 24 are whole numbers (with dither when asked); 32 is floating point */
export type WavDepth = 16 | 24 | 32

export function encodeWav(c: Clip, depth: WavDepth, dither: boolean): Blob {
  void c
  void depth
  void dither
  return todo()
}

/** Channels interleaved as 32-bit floats (L R L R …), clipped to ±1: what ffmpeg reads as f32le */
export function interleave(c: Clip): Float32Array {
  void c
  return todo()
}
