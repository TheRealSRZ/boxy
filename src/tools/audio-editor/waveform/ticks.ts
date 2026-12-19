/** Time ruler steps: a "nice" label spacing for the zoom, with smaller ticks between */

/** [seconds between labels, smaller ticks per label] */
const STEPS: readonly [number, number][] = [
  [0.001, 5],
  [0.002, 4],
  [0.005, 5],
  [0.01, 5],
  [0.02, 4],
  [0.05, 5],
  [0.1, 5],
  [0.2, 4],
  [0.5, 5],
  [1, 5],
  [2, 4],
  [5, 5],
  [10, 5],
  [15, 3],
  [30, 3],
  [60, 6],
  [120, 4],
  [300, 5],
  [600, 5],
  [900, 3],
  [1800, 3],
  [3600, 6],
  [7200, 4],
]

export interface RulerStep {
  /** Seconds between labels */
  step: number
  /** Smaller ticks per label */
  minor: number
  /** Decimals the labels need */
  decimals: number
}

/** The smallest step that leaves at least `minPx` between labels */
export function rulerStep(secondsPerPx: number, minPx = 72): RulerStep {
  const [step, minor] = STEPS.find(([s]) => s / secondsPerPx >= minPx) ?? STEPS[STEPS.length - 1]
  return { step, minor, decimals: decimalsFor(step) }
}

/** Decimals needed to tell times `step` seconds apart */
export function decimalsFor(step: number): number {
  return step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3
}
