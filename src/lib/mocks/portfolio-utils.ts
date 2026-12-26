/**
 * Portfolio calculation utilities
 * Mirrors the logic from crypto_portfolio.r
 */

import type { 
  PortfolioHolding, 
  PortfolioSummary, 
  TargetAllocation,
  AllocationSlice 
} from '../types/portfolio-view'
import { rawHoldings, targetPercentages, mockPrices, type RawHolding } from './portfolio-data'

// Color palette for pie chart (deterministic based on index)
const CHART_COLORS = [
  '#f97316', // orange
  '#3b82f6', // blue
  '#22c55e', // green
  '#a855f7', // purple
  '#ec4899', // pink
  '#14b8a6', // teal
  '#f59e0b', // amber
  '#6366f1', // indigo
  '#ef4444', // red
  '#84cc16', // lime
  '#06b6d4', // cyan
  '#8b5cf6', // violet
]

/**
 * Calculate portfolio summary from raw holdings and prices
 * This replicates the R script logic
 */
export function calculatePortfolio(
  holdings: RawHolding[] = rawHoldings,
  priceOf: (assetId: string, portfolioId?: string) => { price: number; change24h?: number } | undefined = (id) => mockPrices[id],
  targets = targetPercentages,
  /** What the shares are of, when that is known better than by adding up the rows. */
  total?: number,
): PortfolioSummary {
  // Step 1: Calculate holdings with values
  const portfolioHoldings: PortfolioHolding[] = holdings
    .map((holding) => {
      const quantity = holding.sources.reduce((sum, s) => sum + s.amount, 0)
      // By asset id only. A miss means the source could not price this asset,
      // and the honest answer to that is "unknown", not another asset's price:
      // the symbol fallback that used to sit here put $1.89M of impostor USDT
      // on the dashboard at Tether's quote (2026-08-02).
      const valued = holding.sources.flatMap((s) => {
        const quote = priceOf(holding.assetId, s.portfolioId)
        return quote ? [{ ...s, ...quote, value: s.amount * quote.price }] : []
      })
      const value = valued.reduce((sum, s) => sum + s.value, 0)
      // One asset has one price, but each portfolio is read by a request of its own.
      const largest = valued.reduce<(typeof valued)[number] | undefined>((a, b) => (a && a.value >= b.value ? a : b), undefined)

      return {
        assetId: holding.assetId,
        symbol: holding.symbol,
        name: holding.name,
        quantity,
        price: largest?.price ?? 0,
        value,
        percentage: 0, // will calculate after total
        change24h: largest?.change24h,
        // An unpriced holding is present but unvalued — a different statement
        // from a position worth zero, and the reason a $0 row is not noise.
        unpriced: valued.length === 0,
        partlyUnpriced: valued.length > 0 && holding.sources.some((s) => s.amount !== 0 && !priceOf(holding.assetId, s.portfolioId)),
        pricedIds: valued.flatMap((s) => s.holdingId ?? []),
        sources: holding.sources.filter(s => s.amount > 0), // exclude zero balances
      }
    })
    // Unpriced rows stay. Dropping them traded a total that lies upward for one
    // that lies downward, and hid the very positions the coverage report names.
    .filter((h) => h.quantity > 0 || h.value > 0)

  // Step 2: Calculate total and percentages
  const totalValue = total ?? portfolioHoldings.reduce((sum, h) => sum + h.value, 0)
  
  portfolioHoldings.forEach((h) => {
    h.percentage = totalValue > 0 ? (h.value / totalValue) * 100 : 0
  })

  // Step 3: Sort by value descending
  portfolioHoldings.sort((a, b) => b.value - a.value)

  // Step 4: Calculate target allocations with diffs
  const allocations: TargetAllocation[] = Object.entries(targets)
    .map(([assetId, targetPct]) => {
      const holding = portfolioHoldings.find((h) => h.assetId === assetId)
      const currentPct = holding?.percentage || 0
      const diff = currentPct - targetPct
      const diffValue = (diff / 100) * totalValue

      return {
        assetId,
        symbol: holding?.symbol || assetId.toUpperCase(),
        targetPercentage: targetPct,
        currentPercentage: Math.round(currentPct),
        diff: Math.round(diff),
        diffValue: Math.round(diffValue), // whole dollars
      }
    })
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)) // sort by largest deviation

  return {
    totalValue,
    holdings: portfolioHoldings,
    allocations,
    lastUpdated: new Date(),
  }
}

/**
 * What the total gained over 24 hours, by the positions whose change is known: in
 * money, and in percent of what those positions were worth a day ago. No change
 * when there is none to go by; what is not in it is told beside it.
 */
export function totalChange24h({ holdings, totalValue }: Pick<PortfolioSummary, 'holdings' | 'totalValue'>) {
  let now = 0
  let before = 0
  let fellToZero = 0
  for (const { value, change24h } of holdings) {
    if (change24h === undefined) continue
    // At -100% nothing is left to tell the former value by.
    if (change24h <= -100) {
      fellToZero++
      continue
    }
    now += value
    before += value / (1 + change24h / 100)
  }
  return {
    change: before > 0 ? { value: now - before, percentage: ((now - before) / before) * 100 } : undefined,
    /** Percent of the total that is not in it. */
    leftOut: totalValue > 0 ? Math.max(0, (1 - now / totalValue) * 100) : 0,
    /** Assets not in it that are worth nothing now, so no part of the total tells of them. */
    fellToZero,
  }
}

/**
 * Get data formatted for pie chart
 * Groups small holdings into "Other" category
 */
export function getAllocationChartData(
  summary: PortfolioSummary,
  maxSlices = 10,
  minPercentage = 1
): AllocationSlice[] {
  const slices: AllocationSlice[] = []
  let otherValue = 0
  let otherPercentage = 0

  summary.holdings.forEach((holding, index) => {
    if (slices.length < maxSlices - 1 && holding.percentage >= minPercentage) {
      slices.push({
        assetId: holding.assetId,
        symbol: holding.symbol,
        value: holding.value,
        percentage: holding.percentage,
        color: CHART_COLORS[index % CHART_COLORS.length],
      })
    } else {
      otherValue += holding.value
      otherPercentage += holding.percentage
    }
  })

  if (otherValue > 0) {
    slices.push({
      assetId: 'other',
      symbol: 'Other',
      value: otherValue,
      percentage: otherPercentage,
      color: '#71717a', // zinc-500
    })
  }

  return slices
}

/**
 * Format currency for display. A decimal string is formatted exactly, without
 * passing through a float.
 */
export function formatCurrency(value: number | `${number}`, decimals = 0): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

/**
 * Format percentage for display
 */
export function formatPercentage(value: number, decimals = 1): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(decimals)}%`
}

/**
 * Format quantity based on magnitude
 */
export function formatQuantity(value: number): string {
  if (value >= 1000) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
  }
  if (value >= 1) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  if (value >= 0.01) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 4 })
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 6 })
}
