import { describe, expect, it } from 'vitest'
import { calendarPeriod, customPeriod } from './period'

// The last hour of December in UTC, already January to the east.
const NEW_YEAR = new Date('2025-12-31T23:30:00Z')

describe('calendarPeriod', () => {
  it.each([
    ['month', '2025-12-01', '2026-01-01', 'December 2025'],
    ['quarter', '2025-10-01', '2026-01-01', 'Q4 2025'],
    ['year', '2025-01-01', '2026-01-01', '2025'],
  ] as const)('cuts a %s in UTC, the end not included', (unit, from, to, label) => {
    expect(calendarPeriod(unit, NEW_YEAR)).toEqual({ from: `${from}T00:00:00.000Z`, to: `${to}T00:00:00.000Z`, label })
  })

  it('steps across the year boundary both ways', () => {
    expect(calendarPeriod('month', NEW_YEAR, 1).label).toBe('January 2026')
    expect(calendarPeriod('quarter', new Date('2026-02-10T00:00:00Z'), -1).label).toBe('Q4 2025')
  })
})

describe('customPeriod', () => {
  it('includes both days', () => {
    expect(customPeriod('2026-03-05', '2026-03-05')).toMatchObject({
      from: '2026-03-05T00:00:00.000Z',
      to: '2026-03-06T00:00:00.000Z',
    })
  })

  it('refuses days in the wrong order and a day not chosen', () => {
    expect(customPeriod('2026-03-06', '2026-03-05')).toBeUndefined()
    expect(customPeriod('', '2026-03-05')).toBeUndefined()
  })
})
