import { describe, expect, it } from 'vitest'
import type { Account, Holding, Portfolio } from '@/lib/api/backend-types'
import type { PortfolioHolding } from '@/lib/types/portfolio-view'
import { aggregateHeld } from './use-held-assets'

const stamp = { userId: 'u-1', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' }
const real: Portfolio = { ...stamp, id: 'p-real', name: 'Main' }
const paper: Portfolio = { ...stamp, id: 'p-paper', name: 'Paper model', excludedFromTotals: true }

const account = (id: string, portfolioId: string): Account => ({
  ...stamp,
  id,
  name: id,
  type: 'ACCOUNT_TYPE_MANUAL',
  portfolioId,
})
const accounts = [account('acc-real', 'p-real'), account('acc-paper', 'p-paper')]

const holding = (id: string, accountId: string, amount: string): Holding => ({
  id,
  amount,
  decimals: 0,
  assetId: 'a-1',
  accountId,
  createdAt: stamp.createdAt,
  updatedAt: stamp.updatedAt,
})

// What the cross-portfolio summary says: it never sees the flagged portfolio.
const summaryRow: PortfolioHolding = {
  assetId: 'a-1',
  symbol: 'A',
  name: 'A',
  quantity: 3,
  price: 10,
  value: 30,
  percentage: 100,
  sources: [],
}

// The list is an inventory, so a position in a portfolio kept out of totals is
// listed — but its quantity must not be added next to a value that leaves it
// out, and it must not read as counted.
describe('held row with a position in a portfolio kept out of totals', () => {
  it('keeps the flagged quantity out of the counted sum when the asset is also held for real', () => {
    const [row] = aggregateHeld(
      [holding('h-real', 'acc-real', '3'), holding('h-paper', 'acc-paper', '5')],
      [],
      accounts,
      [real, paper],
      [summaryRow]
    )
    expect(row).toMatchObject({
      quantity: 3,
      value: 30,
      state: 'partial',
      excludedPositions: 0,
      outOfTotalsPositions: 1,
      outOfTotalsPortfolios: ['Paper model'],
    })
  })

  it('marks an asset held only in the flagged portfolio as out of the total', () => {
    // Own portfolio on the holding wins over the account's.
    const own = { ...holding('h-paper', 'acc-real', '5'), portfolioId: 'p-paper' }
    const [row] = aggregateHeld([own], [], accounts, [real, paper], [])
    expect(row).toMatchObject({
      quantity: 0,
      state: 'excluded',
      excludedPositions: 0,
      outOfTotalsPositions: 1,
      outOfTotalsPortfolios: ['Paper model'],
    })
    expect(row.value).toBeUndefined()
  })
})
