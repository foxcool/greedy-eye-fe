/**
 * The periods of the cash flow page. The backend cuts months in UTC, so every
 * boundary here is a UTC midnight, whatever zone the reader is in.
 */

export type PeriodUnit = 'month' | 'quarter' | 'year' | 'custom'
type CalendarUnit = Exclude<PeriodUnit, 'custom'>

export interface Period {
  /** ISO time, inclusive. */
  from: string
  /** ISO time, exclusive. */
  to: string
  label: string
}

const MONTHS: Record<CalendarUnit, number> = { month: 1, quarter: 3, year: 12 }

/** The calendar period `day` falls in, moved by `step` periods. */
export function calendarPeriod(unit: CalendarUnit, day: Date, step = 0): Period {
  const size = MONTHS[unit]
  const year = day.getUTCFullYear()
  const first = Math.floor(day.getUTCMonth() / size) * size + step * size
  const from = new Date(Date.UTC(year, first, 1))
  const to = new Date(Date.UTC(year, first + size, 1))
  const label = {
    month: monthLabel(from.toISOString()),
    quarter: `Q${from.getUTCMonth() / 3 + 1} ${from.getUTCFullYear()}`,
    year: String(from.getUTCFullYear()),
  }[unit]
  return { from: from.toISOString(), to: to.toISOString(), label }
}

/** Two days, both included; undefined when they do not make a period. */
export function customPeriod(firstDay: string, lastDay: string): Period | undefined {
  const [from, last] = [firstDay, lastDay].map((d) => Date.parse(`${d}T00:00:00Z`))
  if (Number.isNaN(from) || Number.isNaN(last) || last < from) return undefined
  return {
    from: new Date(from).toISOString(),
    to: new Date(last + 86_400_000).toISOString(),
    label: `${firstDay} to ${lastDay}`,
  }
}

export function monthLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
