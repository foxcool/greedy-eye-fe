import { describe, expect, it } from 'vitest'
import type { GetSpendingReportResponse } from '@/lib/api/backend-types'
import { calendarPeriod } from '@/lib/cashflow/period'
import { budgetMonth, budgetProblem, elapsed, moneyIn } from './budget'

// Invented figures, in cents.
const report = (r: Partial<GetSpendingReportResponse> = {}): GetSpendingReportResponse => ({
  valueDecimals: 2, value: '154000', oneOffValue: '30000', unclassifiedValue: '12000', ...r,
})

describe('the month against the budget', () => {
  it('leaves one-off spending out and unclassified in', () => {
    expect(budgetMonth('2000', report(), true)).toEqual({
      spent: { value: '1240', percent: 62, left: '760', isOver: false },
      oneOff: '300', unclassified: '120', missing: [], priceless: [],
    })
  })

  it('says how much is over', () => {
    expect(budgetMonth('1000.50', report(), true).spent).toEqual({ value: '1240', percent: 123, left: '239.5', isOver: true })
  })

  it('does not say 100% a cent before the budget is reached', () => {
    expect(budgetMonth('1240.01', report(), true).spent).toMatchObject({ percent: 99, left: '0.01', isOver: false })
    expect(budgetMonth('1240', report(), true).spent).toMatchObject({ percent: 100, left: '0', isOver: false })
  })

  it('keeps every digit of an amount a float cannot hold', () => {
    const big = report({ valueDecimals: 18, value: '9007199254740993120000000000000000', oneOffValue: '0' })
    expect(budgetMonth('9007199254740994', big, true).spent).toMatchObject({ value: '9007199254740993.12', left: '0.88' })
  })

  it('states a zero when nothing is missing', () => {
    expect(budgetMonth('2000', { valueDecimals: 2 }, true)).toEqual({
      spent: { value: '0', percent: 0, left: '2000', isOver: false }, oneOff: undefined, unclassified: undefined, missing: [], priceless: [],
    })
  })

  it.each<[string, Partial<GetSpendingReportResponse>, RegExp]>([
    ['outflows without a price near the date', { unvalued: [{ symbol: 'ETH', events: 2, priceGap: true }] }, /2 outflows in ETH without a price/],
    ['an unread account', { unread: [{ accountName: 'Cold', chain: 'eth', reason: 'no reader' }] }, /Cold on eth: no reader/],
    ['a gap in the history', { gaps: ['history is read up to 3 March'] }, /up to 3 March/],
    ['movements of the month that were not recorded', { skippedMovements: 3, undatedSkippedMovements: 1, warnings: ['2 movements could not be recorded'] }, /2 movements/],
  ])('takes a zero beside %s for unknown, and keeps a figure', (_name, lack, words) => {
    // Regular spending of zero: the one-off part alone has a value.
    const zero = budgetMonth('2000', report({ value: '30000', ...lack }), true)
    expect(zero.spent).toBeUndefined()
    expect(zero.oneOff).toBe('300')
    expect(zero.missing).toEqual([expect.stringMatching(words)])
    const some = budgetMonth('2000', report(lack), true)
    expect(some.spent?.value).toBe('1240')
    expect(some.missing).toHaveLength(1)
  })
})

it.each<[string, Partial<GetSpendingReportResponse>]>([
  ['a chain that shows not every movement', {}],
  ['skipped movements of no known date', { skippedMovements: 2, undatedSkippedMovements: 2 }],
])('keeps a zero beside a warning about %s, and the warning', (_name, more) => {
  const month = budgetMonth('2000', report({ value: '0', oneOffValue: '0', warnings: ['a warning'], ...more }), true)
  expect(month.spent).toEqual({ value: '0', percent: 0, left: '2000', isOver: false })
  expect(month.missing).toEqual(['a warning'])
})

it('takes a token without any price for spam in dollars only', () => {
  const spam = { value: '0', oneOffValue: '0', unvalued: [{ symbol: 'SPAM', events: 1 }] }
  const line = '1 outflow in assets nothing prices (SPAM)'
  expect(budgetMonth('2000', report(spam), true)).toMatchObject({ spent: { value: '0', percent: 0 }, missing: [], priceless: [line] })
  const other = budgetMonth('2000', report(spam), false)
  expect(other).toMatchObject({ missing: [line], priceless: [] })
  expect(other.spent).toBeUndefined()
  // Beside a coin that does have prices the zero is unknown again.
  const both = report({ ...spam, unvalued: [...spam.unvalued, { symbol: 'ETH', events: 1, priceGap: true }] })
  expect(budgetMonth('2000', both, true).spent).toBeUndefined()
})

it('measures the month in UTC', () => {
  const april = calendarPeriod('month', new Date('2026-04-10T00:00:00Z'))
  expect(elapsed(april, new Date('2026-04-01T00:00:00Z'))).toBe(0)
  expect(elapsed(april, new Date('2026-04-16T00:00:00Z'))).toBe(0.5)
  expect(elapsed(april, new Date('2026-05-02T00:00:00Z'))).toBe(1)
})

it('writes money in the currency of the budget', () => {
  expect(moneyIn('1240', 'usd')).toBe('$1,240.00')
  expect(moneyIn('80000.5', 'RUB')).toBe('80,000.50 RUB')
  expect(moneyIn('0.0512', 'btc')).toBe('0.0512 BTC')
  expect(moneyIn('0', 'btc')).toBe('0.00 BTC')
})

it.each([
  [{ amount: '2 500', currency: 'USD' }, 'amount'],
  [{ amount: '1e3', currency: 'USD' }, 'amount'],
  [{ amount: '0.00', currency: 'USD' }, 'amount'],
  [{ amount: '2500', currency: '' }, 'currency'],
  [{ amount: '2500.50', currency: 'USD' }, undefined],
])('checks %o', (budget, field) => {
  expect(budgetProblem(budget)?.field).toBe(field)
})
