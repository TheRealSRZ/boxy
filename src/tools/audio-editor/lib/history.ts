/**
 * Undo and redo. Keeps whole states. Clips share the channel arrays an edit
 * didn't touch, so each array is counted once however many states hold it;
 * the oldest states are dropped when they'd use more than `budgetBytes`
 * (the current one is always kept).
 */

export interface HistoryEntry<T> {
  state: T
  /** What the edit that made this state did, e.g. "Fade in" ("Undo Fade in") */
  label: string
}

export class History<T> {
  /** Every kept state, oldest first; entries[index] is the current one */
  private entries: HistoryEntry<T>[] = []
  private index = 0
  /** How many kept states hold each array */
  private refs = new Map<Float32Array, number>()
  private bytes = 0
  private readonly arrays: (state: T) => readonly Float32Array[]
  private readonly budget: number

  /** `arrays` lists the sample arrays a state holds (for counting memory) */
  constructor(
    initial: T,
    arrays: (state: T) => readonly Float32Array[],
    budgetBytes = 1.5 * 1024 ** 3,
  ) {
    this.arrays = arrays
    this.budget = budgetBytes
    this.reset(initial)
  }

  /** Bytes of sample data held by all the kept states together */
  get usedBytes(): number {
    return this.bytes
  }

  /** How many states are kept (current included) */
  get size(): number {
    return this.entries.length
  }

  get current(): T {
    return this.entries[this.index].state
  }

  /** Add a new state on top; anything that could be redone is dropped */
  push(state: T, label: string): void {
    for (const e of this.entries.splice(this.index + 1)) this.release(e.state)
    this.entries.push({ state, label })
    this.hold(state)
    this.index = this.entries.length - 1
    this.trim()
  }

  /** Replace the current state without a new undo step (e.g. markers moved) */
  replace(state: T): void {
    const e = this.entries[this.index]
    this.hold(state)
    this.release(e.state)
    this.entries[this.index] = { state, label: e.label }
    this.trim()
  }

  get canUndo(): boolean {
    return this.index > 0
  }

  get canRedo(): boolean {
    return this.index < this.entries.length - 1
  }

  /** Label of the edit Undo would take back */
  get undoLabel(): string | null {
    return this.canUndo ? this.entries[this.index].label : null
  }

  get redoLabel(): string | null {
    return this.canRedo ? this.entries[this.index + 1].label : null
  }

  undo(): T {
    if (this.canUndo) this.index--
    return this.current
  }

  redo(): T {
    if (this.canRedo) this.index++
    return this.current
  }

  /** Start again from one state (a new file) */
  reset(state: T): void {
    this.entries = [{ state, label: '' }]
    this.index = 0
    this.refs.clear()
    this.bytes = 0
    this.hold(state)
  }

  /** Count a state's arrays (each distinct array once) */
  private hold(state: T): void {
    for (const a of new Set(this.arrays(state))) {
      const n = this.refs.get(a) ?? 0
      if (n === 0) this.bytes += a.byteLength
      this.refs.set(a, n + 1)
    }
  }

  private release(state: T): void {
    for (const a of new Set(this.arrays(state))) {
      const n = this.refs.get(a) ?? 0
      if (n <= 1) {
        if (n === 1) this.bytes -= a.byteLength
        this.refs.delete(a)
      } else {
        this.refs.set(a, n - 1)
      }
    }
  }

  /**
   * Drop states while over budget: the oldest first, then (when undo alone
   * can't make room) the furthest redo states. The current one stays.
   */
  private trim(): void {
    while (this.bytes > this.budget && this.entries.length > 1) {
      if (this.index > 0) {
        const [old] = this.entries.splice(0, 1)
        this.release(old.state)
        this.index--
      } else {
        const old = this.entries.pop()
        if (old) this.release(old.state)
      }
    }
  }
}
