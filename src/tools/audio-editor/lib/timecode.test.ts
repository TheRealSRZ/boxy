import { describe, expect, it } from 'vitest'
import { formatTime, parseTime } from './timecode'

describe('formatTime', () => {
  it('writes minutes and seconds', () => {
    expect(formatTime(75.25)).toBe('1:15.250')
    expect(formatTime(0)).toBe('0:00.000')
    expect(formatTime(5.5, 1)).toBe('0:05.5')
    expect(formatTime(5.5, 0)).toBe('0:06')
    expect(formatTime(599.999)).toBe('9:59.999')
  })

  it('adds hours when needed', () => {
    expect(formatTime(3723)).toBe('1:02:03.000')
    expect(formatTime(36000, 0)).toBe('10:00:00')
  })

  it('never shows 60 seconds or 60 minutes after rounding', () => {
    expect(formatTime(59.9996)).toBe('1:00.000')
    expect(formatTime(59.96, 1)).toBe('1:00.0')
    expect(formatTime(119.5, 0)).toBe('2:00')
    expect(formatTime(3599.9999)).toBe('1:00:00.000')
  })

  it('handles odd input', () => {
    expect(formatTime(-1.5)).toBe('-0:01.500')
    expect(formatTime(NaN)).toBe('0:00.000')
    expect(formatTime(Infinity, 0)).toBe('0:00')
    expect(formatTime(1.23456, 7)).toBe('0:01.235')
  })
})

describe('parseTime', () => {
  it('reads plain seconds', () => {
    expect(parseTime('90')).toBe(90)
    expect(parseTime('90.5')).toBe(90.5)
    expect(parseTime('.5')).toBe(0.5)
    expect(parseTime('0')).toBe(0)
  })

  it('reads colon forms', () => {
    expect(parseTime('1:30')).toBe(90)
    expect(parseTime('1:30.5')).toBe(90.5)
    expect(parseTime('1:02:03.25')).toBe(3723.25)
    expect(parseTime('0:00.001')).toBeCloseTo(0.001)
  })

  it('reads units', () => {
    expect(parseTime('90s')).toBe(90)
    expect(parseTime('1m30s')).toBe(90)
    expect(parseTime('1h 2m 3.5s')).toBe(3723.5)
    expect(parseTime('250ms')).toBeCloseTo(0.25)
    expect(parseTime('1.5min')).toBe(90)
    expect(parseTime('2M')).toBe(120)
  })

  it('tolerates whitespace and a decimal comma', () => {
    expect(parseTime('  1:30,5 ')).toBe(90.5)
    expect(parseTime('2,25')).toBe(2.25)
    expect(parseTime('1 m 30 s')).toBe(90)
  })

  it('round-trips formatTime', () => {
    for (const s of [0, 0.001, 12.345, 75.25, 3723.5, 59.999])
      expect(parseTime(formatTime(s))).toBeCloseTo(s, 3)
  })

  it('returns null for what it cannot read', () => {
    for (const bad of [
      '',
      '   ',
      '-5',
      '-1:00',
      'NaN',
      'abc',
      '1:75',
      '1:2:3:4',
      '1.5:30',
      '1::30',
      '1:',
      '5x',
      's',
      '1m30',
      'm30s',
      '1.2.3',
      'Infinity',
    ])
      expect(parseTime(bad), bad).toBeNull()
  })
})
