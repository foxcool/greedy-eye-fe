/**
 * UI-specific types for portfolio visualization
 * These extend/simplify API types for display purposes
 */

export interface PortfolioHolding {
  assetId: string           // coingecko ID (e.g., "bitcoin")
  symbol: string            // display symbol (e.g., "BTC")
  name: string              // full name (e.g., "Bitcoin")
  quantity: number          // total amount across all sources
  price: number             // current price in USD
  value: number             // sum over the sources that have a price
  percentage: number        // % of total portfolio
  change24h?: number        // 24h price change %; absent when not known
  // True when no price was found for this asset. The row is shown as
  // present-but-unvalued rather than dropped or filled with someone else's
  // quote; see ValuationCoverage for why the backend left it out of the total.
  unpriced?: boolean
  // Some of the quantity has a price and some does not, so value covers less than
  // quantity: the backend refuses an asset in one portfolio and not in another.
  partlyUnpriced?: boolean
  // Backend ids of the positions that have a price.
  pricedIds?: string[]
  sources: HoldingSource[]  // breakdown by account
}

// Analytic views show economic axes only. Custody type, chain and address are
// technical: they live in Settings -> Accounts and on the asset card, so a
// source carries just the account name and the amount held there.
export interface HoldingSource {
  name: string              // account name, e.g. "eth main", "binance"
  amount: number
  // The position behind it and the portfolio it is in; absent in demo mode.
  holdingId?: string
  portfolioId?: string
}

export interface TargetAllocation {
  assetId: string
  symbol: string
  targetPercentage: number
  currentPercentage: number
  diff: number              // current - target (positive = overweight)
  diffValue: number         // diff in USD
}

// What the backend could and could not value, as reported by
// CalculatePortfolioValue. The total covers priced holdings only, so a consumer
// showing the number is expected to show this beside it (ADR-008).
export interface ValuationCoverage {
  pricedCount?: number
  unpricedCount?: number
  /** Capped list; unpricedTruncated says whether more exist than are listed. */
  unpriced?: UnpricedHolding[]
  unpricedTruncated?: boolean
}

export interface UnpricedHolding {
  holdingId?: string
  assetId?: string
  symbol?: string
  reason?: string
  // The portfolio of somebody else it is in; absent on the reader's own.
  sharedPortfolioId?: string
}

// Holdings the backend valued but kept out of the total (quarantined or
// excluded), as reported by CalculatePortfolioValue. Value is in the quote
// currency, already scaled by the response's decimals.
export interface ExcludedHoldings {
  count: number
  value: number
}

export interface PortfolioSummary {
  totalValue: number
  holdings: PortfolioHolding[]
  /** Merged across the portfolios this summary covers; absent in demo mode. */
  coverage?: ValuationCoverage
  /** Summed over the same portfolios as totalValue; absent in demo mode. */
  excluded?: ExcludedHoldings
  /** Names of portfolios whose valuation failed: the total is without them. */
  notValued?: string[]
  allocations: TargetAllocation[]
  lastUpdated: Date
  isLivePrices?: boolean          // true if prices from live API
  portfolioId?: string            // backend portfolio ID if connected
  dataSource?: 'backend' | 'mock'
}

// For charts (index signature required for Recharts compatibility)
export interface AllocationSlice {
  assetId: string
  symbol: string
  value: number
  percentage: number
  color: string
  [key: string]: string | number
}
