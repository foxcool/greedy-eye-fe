import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { useUpdateHolding } from '@/hooks/use-holdings'
import { useInventory } from '@/hooks/use-inventory'
import { usePortfolio } from '@/hooks/use-portfolio'
import { useLatestPrice, usePricingStatus } from '@/hooks/use-assets'
import type { Account, Asset, Holding, Portfolio } from '@/lib/api/backend-types'
import { HoldingsSection } from './holdings-section'

vi.mock('@/hooks/use-inventory', () => ({ useInventory: vi.fn() }))
vi.mock('@/hooks/use-holdings', () => ({ useUpdateHolding: vi.fn() }))
vi.mock('@/hooks/use-portfolio', () => ({ usePortfolio: vi.fn() }))
vi.mock('@/hooks/use-assets', () => ({ useLatestPrice: vi.fn(), usePricingStatus: vi.fn() }))

const stamp = { userId: 'u-1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }
const asset: Asset = {
  ...stamp,
  id: 'a-1',
  name: 'Paper',
  symbol: 'PAPR',
  type: 'ASSET_TYPE_CRYPTOCURRENCY',
  tags: [],
}
const paper: Portfolio = { ...stamp, id: 'p-paper', name: 'Paper model', excludedFromTotals: true }
const wallet: Account = {
  ...stamp,
  id: 'acc-1',
  name: 'Main wallet',
  type: 'ACCOUNT_TYPE_WALLET',
}
const holding: Holding = {
  ...stamp,
  id: 'h-1',
  amount: '100000000',
  decimals: 8,
  assetId: asset.id,
  accountId: wallet.id,
  portfolioId: paper.id,
}

const queryStub = (data: unknown, state: { isSuccess?: boolean; isError?: boolean } = {}) =>
  ({ data, isSuccess: state.isSuccess ?? data !== undefined, isError: state.isError ?? false }) as never

function stubQueries({
  portfolios = [paper] as Portfolio[] | null,
  error = null as Error | null,
  held = holding,
} = {}) {
  vi.mocked(useInventory).mockReturnValue({
    holdings: [held],
    accounts: [wallet],
    portfolios: portfolios ?? undefined,
    complete: portfolios !== null,
    foreignAccountIds: new Set(),
    membershipError: error,
    error,
  })
  vi.mocked(useUpdateHolding).mockReturnValue({ isPending: false, mutate: vi.fn() } as never)
  vi.mocked(usePortfolio).mockReturnValue(
    queryStub({
      coverage: { unpriced: [] },
      holdings: [{ assetId: asset.id, unpriced: false }],
    })
  )
  vi.mocked(useLatestPrice).mockReturnValue({ data: undefined } as never)
  vi.mocked(usePricingStatus).mockReturnValue({ data: [], isSuccess: true } as never)
}

function renderSection() {
  render(<HoldingsSection asset={asset} />)
  return screen.getByText('Main wallet').closest('tr')!
}

describe('HoldingsSection status while portfolio membership is unknown', () => {
  beforeEach(() => stubQueries())

  it('does not call a position In total while the portfolios are still loading', () => {
    // Accounts resolved, portfolios have not: an empty list must not read as
    // "no flagged portfolio" and promote the position to counted.
    stubQueries({ portfolios: null })
    const row = renderSection()

    expect(within(row).queryByText('In total')).not.toBeInTheDocument()
    expect(within(row).getByText('Pending')).toBeInTheDocument()
    expect(screen.queryByText('Counted in your total.')).not.toBeInTheDocument()
    expect(screen.getAllByText(/Checking — portfolios and accounts have not loaded yet/)).toHaveLength(1)
  })

  it('says the status could not be determined when the portfolios query fails', () => {
    stubQueries({ portfolios: null, error: new Error('HTTP 503') })
    const row = renderSection()

    expect(within(row).queryByText('In total')).not.toBeInTheDocument()
    expect(within(row).getByText('Not determined')).toBeInTheDocument()
    expect(screen.queryByText('Counted in your total.')).not.toBeInTheDocument()
    expect(
      screen.getByText(/The status could not be determined: the portfolios or accounts did not load/)
    ).toBeInTheDocument()
  })
})

it('shows a holding and a price without decimals as whole numbers: the server omits a zero', () => {
  stubQueries({ held: { ...holding, amount: '42', decimals: undefined } })
  vi.mocked(useLatestPrice).mockReturnValue({ data: { last: '3' } } as never)
  const row = renderSection()

  expect(within(row).getByText('0d', { exact: false })).toHaveTextContent('·0d')
  expect(row).toHaveTextContent('42')
  expect(row).toHaveTextContent('$126')
  expect(row).not.toHaveTextContent('NaN')
})

describe('HoldingsSection row dimming', () => {
  it('dims a holding kept out only by its portfolio, without changing its button', () => {
    stubQueries()
    const row = renderSection()

    expect(row).toHaveClass('opacity-40')
    expect(within(row).getByRole('button', { name: 'Exclude' })).toBeInTheDocument()
    expect(
      screen.getByText(/This position sits in “Paper model”, a portfolio kept out of totals/)
    ).toBeInTheDocument()
  })
})
