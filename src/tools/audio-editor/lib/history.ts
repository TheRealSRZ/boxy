// @ts-nocheck -- placeholder until this module is built; delete this line then
/**
 * Undo and redo. Keeps whole states. Clips share the channel arrays an edit
 * didn't touch, so each array is counted once however many states hold it;
 * the oldest states are dropped when they'd use more than `budgetBytes`
 * (the current one is always kept).
 */

const todo = (): never => {
  throw new Error('Not built yet')
}

export interface HistoryEntry<T> {
  state: T
  /** What the edit that made this state did, e.g. "Fade in" ("Undo Fade in") */
  label: string
}

export class History<T> {
  /** `arrays` lists the sample arrays a state holds (for counting memory) */
  constructor(
    initial: T,
    private arrays: (state: T) => readonly Float32Array[],
    private budgetBytes = 1.5 * 1024 ** 3,
  ) {
    void initial
    void this.arrays
    void this.budgetBytes
  }

  get current(): T {
    return todo()
  }

  /** Add a new state on top; anything that could be redone is dropped */
  push(state: T, label: string): void {
    void state
    void label
    todo()
  }

  /** Replace the current state without a new undo step (e.g. markers moved) */
  replace(state: T): void {
    void state
    todo()
  }

  get canUndo(): boolean {
    return todo()
  }

  get canRedo(): boolean {
    return todo()
  }

  /** Label of the edit Undo would take back */
  get undoLabel(): string | null {
    return todo()
  }

  get redoLabel(): string | null {
    return todo()
  }

  undo(): T {
    return todo()
  }

  redo(): T {
    return todo()
  }

  /** Start again from one state (a new file) */
  reset(state: T): void {
    void state
    todo()
  }
}
