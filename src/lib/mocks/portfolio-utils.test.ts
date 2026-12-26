import { describe, expect, it } from 'vitest'
import type { PortfolioHolding } from '@/lib/types/portfolio-view'
import { totalChange24h } from './portfolio-utils'

const of = (...rows: [value: number, change24h?: number][]) =>
  totalChange24h({
    totalValue: rows.reduce((sum, [value]) => sum + value, 0),
    holdings: rows.map(([value, change24h]) => ({ value, change24h }) as PortfolioHolding),
  })

describe('the change of the total', () => {
  it('is of what the positions were worth a day ago, not of what they are worth now', () => {
    const { change, leftOut } = of([200, 100], [200, 0])
    expect(change!.value).toBeCloseTo(100)
    expect(change!.percentage).toBeCloseTo(33.33, 2)
    expect(leftOut).toBe(0)
  })

  it('is over the known ones alone, and says what share is not in it', () => {
    const { change, leftOut } = of([90, -10], [30])
    expect(change!.value).toBeCloseTo(-10)
    expect(change!.percentage).toBeCloseTo(-10)
    expect(leftOut).toBeCloseTo(25)
  })

  it('is not known when no position has one, and a zero when all stood still', () => {
    expect(of([100], [50]).change).toBeUndefined()
    expect(of().change).toBeUndefined()
    expect(of([100, 0])).toEqual({ change: { value: 0, percentage: 0 }, leftOut: 0, fellToZero: 0 })
  })

  it('counts apart what fell to zero, whose former value nothing tells', () => {
    expect(of([100, 0], [0, -100])).toEqual({ change: { value: 0, percentage: 0 }, leftOut: 0, fellToZero: 1 })
    expect(of([0, -100])).toEqual({ change: undefined, leftOut: 0, fellToZero: 1 })
  })
})
