import { describe, expect, it } from 'vitest'
import { History } from './history'

interface State {
  name: string
  arrays: Float32Array[]
}

const st = (name: string, ...arrays: Float32Array[]): State => ({ name, arrays })
const make = (initial: State, budget?: number) =>
  new History<State>(initial, (s) => s.arrays, budget)

describe('History', () => {
  it('undoes and redoes with labels', () => {
    const h = make(st('a'))
    expect(h.canUndo).toBe(false)
    expect(h.undoLabel).toBeNull()
    h.push(st('b'), 'Fade in')
    h.push(st('c'), 'Normalise')
    expect(h.current.name).toBe('c')
    expect(h.undoLabel).toBe('Normalise')
    expect(h.undo().name).toBe('b')
    expect(h.undoLabel).toBe('Fade in')
    expect(h.redoLabel).toBe('Normalise')
    expect(h.undo().name).toBe('a')
    expect(h.canUndo).toBe(false)
    // Undo at the bottom stays put
    expect(h.undo().name).toBe('a')
    expect(h.redo().name).toBe('b')
    expect(h.redo().name).toBe('c')
    expect(h.canRedo).toBe(false)
    expect(h.redo().name).toBe('c')
  })

  it('push clears the redo stack', () => {
    const h = make(st('a'))
    h.push(st('b'), 'B')
    h.undo()
    h.push(st('c'), 'C')
    expect(h.canRedo).toBe(false)
    expect(h.undo().name).toBe('a')
    expect(h.redo().name).toBe('c')
  })

  it('replace changes the current state without a new step', () => {
    const h = make(st('a'))
    h.push(st('b'), 'Cut')
    h.replace(st('b2'))
    expect(h.current.name).toBe('b2')
    expect(h.undoLabel).toBe('Cut')
    expect(h.undo().name).toBe('a')
    expect(h.redo().name).toBe('b2')
  })

  it('counts a shared array once', () => {
    const shared = new Float32Array(1000) // 4000 bytes
    const h = make(st('a', shared, new Float32Array(1000)))
    expect(h.usedBytes).toBe(8000)
    // Second state shares the first channel, replaces the second
    h.push(st('b', shared, new Float32Array(1000)), 'Edit right')
    expect(h.usedBytes).toBe(12000)
    // An array listed twice in one state counts once too
    h.push(st('c', shared, shared), 'Same')
    expect(h.usedBytes).toBe(12000)
  })

  it('drops the oldest states past the budget, never the current one', () => {
    const arr = () => new Float32Array(250) // 1000 bytes each
    const h = make(st('a', arr()), 3500)
    h.push(st('b', arr()), 'B')
    h.push(st('c', arr()), 'C')
    expect(h.size).toBe(3)
    h.push(st('d', arr()), 'D')
    expect(h.size).toBe(3)
    expect(h.usedBytes).toBe(3000)
    expect(h.undo().name).toBe('c')
    expect(h.undo().name).toBe('b')
    expect(h.canUndo).toBe(false)
    // A single state bigger than the budget is still kept
    h.push(st('huge', new Float32Array(10_000)), 'Huge')
    expect(h.size).toBe(1)
    expect(h.current.name).toBe('huge')
  })

  it('frees arrays only no kept state holds any more', () => {
    const shared = new Float32Array(250)
    const h = make(st('a', shared), 2500)
    h.push(st('b', shared, new Float32Array(250)), 'B')
    h.push(st('c', new Float32Array(250)), 'C')
    // a dropped; shared is still held by b
    h.push(st('d', new Float32Array(250)), 'D')
    expect(h.usedBytes).toBeLessThanOrEqual(2500)
    expect(h.undo().name).toBe('c')
  })

  it('reset starts again from one state', () => {
    const h = make(st('a', new Float32Array(10)))
    h.push(st('b', new Float32Array(10)), 'B')
    h.reset(st('new', new Float32Array(5)))
    expect(h.current.name).toBe('new')
    expect(h.canUndo).toBe(false)
    expect(h.canRedo).toBe(false)
    expect(h.usedBytes).toBe(20)
  })
})
