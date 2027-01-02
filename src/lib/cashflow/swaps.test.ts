import { describe, expect, it } from 'vitest'
import { categoryOptions, delayText, planText, possibleSwaps, possibleSwapsInBurn, spanText, spendingPlanText, swapSpan, worthText } from './swaps'

// Invented figures throughout.
describe('the sum in doubt', () => {
  it.each([
    [undefined, undefined],
    // Looked for and not found.
    [{ value: '0' }, undefined],
    [{ events: 1, value: '30000' }, '1 outflow ($300.00) may be swaps'],
    [{ events: 3, value: '90000', unvaluedEvents: 1 }, '3 outflows ($900.00, 1 without a price) may be swaps'],
    // Not a zero: the money is there, its price is not.
    [{ events: 1, value: '0', unvaluedEvents: 1 }, '1 outflow (no price) may be swaps'],
  ])('%j', (possible, text) => expect(possibleSwaps(possible, 2)).toBe(text))

  it('is the part of the monthly burn, or of the months read when the burn has no such part', () => {
    const burn = { valueDecimals: 2, monthlyValue: '200000', possibleSwaps: { events: 2, value: '60000' } }
    expect(possibleSwapsInBurn({ ...burn, observedPossibleSwapValue: '12000' })).toBe('$120.00 of it may be swaps')
    // What has no price is in no part of the figure, so it is named apart.
    expect(
      possibleSwapsInBurn({ ...burn, possibleSwaps: { events: 3, value: '60000', unvaluedEvents: 1 }, observedPossibleSwapValue: '12000' })
    ).toBe('$120.00 of it may be swaps, 1 more without a price')
    // Both swaps are in months that are not covered.
    expect(possibleSwapsInBurn({ ...burn, observedPossibleSwapValue: '0' })).toBe('in 6 months 2 outflows ($600.00) may be swaps')
    expect(possibleSwapsInBurn({ ...burn, monthlyValue: undefined })).toBe('in 6 months 2 outflows ($600.00) may be swaps')
    expect(possibleSwapsInBurn({ valueDecimals: 2, monthlyValue: '200000' })).toBeUndefined()
  })
})

it('looks at the period and at the six complete months of the burn', () => {
  const now = new Date('2027-01-02T10:00:00Z')
  const span = (from: string, to: string) => spanText(swapSpan({ from: `${from}T00:00:00.000Z`, to: `${to}T00:00:00.000Z` }, now))
  expect(span('2027-01-01', '2028-01-01')).toBe('2026-07-01 to 2027-12-31')
  expect(span('2026-01-01', '2027-01-01')).toBe('2026-01-01 to 2026-12-31')
  expect(span('2026-10-01', '2026-11-01')).toBe('2026-07-01 to 2026-12-31')
})

it('says how long the arrival took', () => {
  const arrival = { eventId: 'in' }
  expect(['0', '59', '60', '150'].map((secondsAfter) => delayText({ arrival, secondsAfter }))).toEqual([
    '0 s later', '59 s later', '1 min later', '3 min later',
  ])
  expect(delayText({ arrival })).toBe('0 s later')
})

it('says that a price is missing, and no more than that', () => {
  const side = { eventId: 'e', amounts: [{ symbol: 'AAA', amount: '1' }] }
  expect(worthText({ ...side, value: '30000' }, 2)).toBe('$300.00')
  expect(worthText(side, 2)).toBe('no price')
  // The value is left out when any one of the movements has no price.
  expect(worthText({ ...side, amounts: [...side.amounts, { symbol: 'BBB', amount: '1' }] }, 2)).toBe('not all priced')
})

describe('what confirming changes', () => {
  const plan = (value?: string, lossValue?: string, arrivalLost?: boolean) =>
    planText({ valueDecimals: 2, swap: { outflow: { eventId: 'out', value }, arrivals: [{ arrival: { eventId: 'in' }, lossValue }], arrivalLost } })

  it('names the sum, where it is counted at all, with what the swap cost', () => {
    expect(plan('30000', '150')).toBe('Spending that counts this account will fall by $300.00, including the $1.50 the swap cost.')
  })
  it('names no cost when more came, or when it is not known', () => {
    expect(plan('30000', '-150')).toBe('Spending that counts this account will fall by $300.00.')
    expect(plan('30000')).toBe('Spending that counts this account will fall by $300.00.')
  })
  it('does not promise that a sum stays when a price is missing', () => {
    expect(plan()).toBe('Not everything that left has a price, so spending that counts this account may fall by a sum not known here.')
  })
  it('promises no change where there is none', () => {
    expect(plan('30000', '150', true)).toMatch(/out of spending already/)
  })
})

describe('recording it as spending', () => {
  const spend = { kind: 'EXPENSE_KIND_SPEND' as const, categoryId: 'c' }
  const lost = (value?: string) => ({ outflow: { eventId: 'out', value }, arrivalLost: true })

  it('adds to spending only what was out of it', () => {
    expect(spendingPlanText(spend, { outflow: { eventId: 'out', value: '30000' } }, 2, 'Food')).toMatch(/keeps it/)
    expect(spendingPlanText(spend, lost('30000'), 2, 'Food')).toMatch(/will rise by \$300\.00\.$/)
    expect(spendingPlanText(spend, lost(), 2, 'Food')).toMatch(/may rise by a sum not known here\.$/)
  })

  it('names a category by its place, and keeps one whose parent did not come', () => {
    expect(categoryOptions([{ id: 'b', name: 'Bus', parentId: 't' }, { id: 't', name: 'Transport' }, { id: 'x', name: 'Left', parentId: 'gone' }])).toEqual([
      { id: 't', label: 'Transport' }, { id: 'b', label: 'Transport: Bus' }, { id: 'x', label: 'Left' },
    ])
  })
})
