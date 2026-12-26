/**
 * Portfolio data hooks
 *
 * Data flow:
 * 1. USE_BACKEND_API=true → holdings and prices from backend (prices are
 *    refreshed server-side by the backend scheduler; the browser never
 *    calls price providers directly)
 * 2. demo mode → mock holdings + deterministic mock prices, no network
 */

import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  calculatePortfolio,
  getAllocationChartData,
} from '@/lib/mocks'
import type { PortfolioSummary, AllocationSlice, ValuationCoverage, ExcludedHoldings } from '@/lib/types/portfolio-view'
import { listPortfolios, listHoldings, listAccounts, calculateMyTotal, calculatePortfolioValue } from '@/lib/api/portfolio-api'
import { listSharedPortfolios } from '@/lib/api/access-api'
import { guestAccounts, inTotal, isShared, knowsMarks } from '@/lib/portfolios/access'
import { listAssetsByIds } from '@/lib/api/assets-api'
import { fetchMyPriceMap, fetchPortfolioPriceMap, OUTSIDE } from '@/lib/api/price-map'
import { buildRawHoldings } from '@/lib/api/adapters'
import { holdingToDecimal, type PortfolioValueResponse } from '@/lib/api/backend-types'
import { usePortfolioScope } from '@/lib/portfolio-scope'
import { listRules, readTargets, TARGET_ALLOCATION_RULE_TYPE } from '@/lib/api/automation-api'
import { USE_BACKEND as USE_BACKEND_API } from '@/lib/config/data-source'

interface PortfolioQueryResult extends PortfolioSummary {
  isLivePrices: boolean
}

/**
 * Merge the per-portfolio coverage reports into one. Counts add up; the capped
 * unpriced lists concatenate, and truncation is sticky — if any portfolio
 * truncated its list, the merged list is short too. A report over several
 * portfolios says of each position which one it is in, and has no id of its own.
 */
function mergeCoverage(values: (PortfolioValueResponse | null)[], ids: (string | undefined)[], shared: Set<string>): ValuationCoverage | undefined {
  const reports = values.flatMap((v, i) => (v?.coverage ? [{ ...v, of: ids[i] }] : []))
  if (reports.length === 0) return undefined
  const sharedId = (id?: string) => (id && shared.has(id) ? id : undefined)

  return reports.reduce<ValuationCoverage>((acc, v) => {
    const c = v.coverage!
    return {
      pricedCount: (acc.pricedCount ?? 0) + (c.pricedCount ?? 0),
      unpricedCount: (acc.unpricedCount ?? 0) + (c.unpricedCount ?? 0),
      unpriced: [...(acc.unpriced ?? []), ...(c.unpriced ?? []).map((u) => ({ ...u, sharedPortfolioId: sharedId(u.portfolioId ?? v.of) }))],
      unpricedTruncated: acc.unpricedTruncated || (c.unpricedTruncated ?? false),
    }
  }, {})
}

/**
 * Sum what the backend kept out of each total. Takes the same per-portfolio
 * responses the total is summed from, so a portfolio flagged out of totals is
 * left out of this line too. Amounts are scaled by their own decimals, as the
 * total is.
 */
export function mergeExcluded(values: (PortfolioValueResponse | null)[]): ExcludedHoldings {
  return values.reduce<ExcludedHoldings>(
    (acc, v) => ({
      count: acc.count + Number(v?.excludedCount ?? 0),
      value: acc.value + holdingToDecimal(v?.excludedValueAmount, v?.decimals ?? 0),
    }),
    { count: 0, value: 0 }
  )
}

export function usePortfolio() {
  // When set, scope all derived data to a single portfolio; otherwise aggregate.
  const { portfolioId } = usePortfolioScope()
  const qc = useQueryClient()

  return useQuery<PortfolioQueryResult>({
    queryKey: ['portfolio', 'summary', { backend: USE_BACKEND_API, portfolioId }],
    queryFn: async () => {
      if (USE_BACKEND_API) {
        // Fetch holdings data from backend
        const [own, shared, myTotal] = await Promise.all([
          listPortfolios(),
          listSharedPortfolios(),
          portfolioId ? null : calculateMyTotal('usd'),
        ])
        const portfolios = [...own, ...shared.portfolios]

        if (portfolios.length === 0 && !portfolioId && !myTotal) {
          // No portfolios yet — return empty portfolio
          return { ...calculatePortfolio([]), isLivePrices: false, dataSource: 'backend' as const }
        }

        // When scoped, value just the one portfolio — flagged or not, on its own
        // it is worth what it holds. Otherwise the server says what the reader's
        // total is and over which portfolios, other people's included. A backend up
        // to 0.38 cannot, and there the marked ones are valued one by one and added
        // up, which leaves out what lies in no portfolio.
        const valuedIds = portfolioId
          ? [portfolioId]
          : (myTotal ? (myTotal.portfolios ?? []) : portfolios.filter(inTotal)).map(p => p.id)
        // Account names of other people's portfolios are asked for by portfolio.
        const guestOf = portfolios.filter(p => isShared(p) && valuedIds.includes(p.id))

        // Fetch all data in parallel. listHoldings is scoped by portfolioId when set;
        // unscoped it has to be told whose set it is, the backend list is raw by
        // default. A backend without marks knows the owner's flag alone.
        const set = myTotal || knowsMarks(portfolios) ? { inMyTotal: true } : { omitExcludedFromTotals: true }
        // Target allocations are per-portfolio, so only fetch the rule when scoped.
        const [holdings, accounts, beValues, prices, rules] = await Promise.all([
          listHoldings(portfolioId ? { portfolioId } : set),
          Promise.all([listAccounts(), ...guestOf.map(async p => guestAccounts(p, await listAccounts(p.id)))]).then(lists => lists.flat()),
          myTotal ? [myTotal] : Promise.all(valuedIds.map(id => calculatePortfolioValue(id, 'usd').catch(() => null))),
          myTotal ? fetchMyPriceMap().then(byPortfolio => ({ byPortfolio, isLive: true })) : fetchPortfolioPriceMap(valuedIds),
          portfolioId ? listRules({ portfolioId }).catch(() => []) : Promise.resolve([]),
        ])
        // Only the assets these holdings point at. This read used to be the
        // whole catalogue — over seven thousand rows of mostly airdropped
        // litter, fifteen pages — to label a few hundred positions
        // (personal-1asm). Same cache key useAssetsByIds builds.
        const heldIds = [...new Set(holdings.map(h => h.assetId))].sort()
        const assets = await qc.ensureQueryData({
          queryKey: ['assets', 'ids', heldIds],
          queryFn: () => listAssetsByIds(heldIds),
        })

        const rawHoldings = buildRawHoldings(holdings, accounts, assets)
        // Targets come from the portfolio's target_allocation rule (keyed by backend
        // asset UUID, matching holdings). Empty when unscoped or no rule set → no
        // allocations are produced and the target UI hides itself.
        const targets = readTargets(rules.find((r) => r.ruleType === TARGET_ALLOCATION_RULE_TYPE))
        // A position is valued in its own portfolio only. One in no portfolio is the
        // reader's, and the backend weighs it together with their other money, so
        // where it gives no price for it the price in a portfolio of theirs stands.
        const sharedIds = new Set(guestOf.map(p => p.id))
        const ownIds = valuedIds.filter(id => !sharedIds.has(id))
        const priceOf = (assetId: string, inPortfolio?: string) => {
          const from = portfolioId ? [portfolioId] : inPortfolio ? [inPortfolio] : [OUTSIDE, ...ownIds]
          return from.map(id => prices.byPortfolio[id]?.[assetId]).find(Boolean)
        }
        // Rows carry a price only where the backend stored one; the rest are
        // marked unpriced and shown as present-but-unvalued.
        // Shares are of the total on screen.
        const portfolio = calculatePortfolio(rawHoldings, priceOf, targets,
          myTotal ? holdingToDecimal(myTotal.totalValueAmount, myTotal.decimals) : undefined)

        // Sum backend-calculated portfolio values (uses stored prices, COALESCE for portfolio_id).
        const beTotal = beValues.reduce((sum, v) => {
          if (!v?.totalValueAmount) return sum
          return sum + holdingToDecimal(v.totalValueAmount, v.decimals)
        }, 0)
        // The backend total wins. It is the one that applies the exclusion flag
        // and the market-depth gate and reports what it left out, so it is the
        // number the coverage line below actually describes. The client sum is
        // a fallback for when the RPC failed outright — it is computed from the
        // heatmap's prices, which cover held assets only, and treating it as
        // authoritative is what let a client-side pricing bug overwrite a
        // correct server total with a 250x overstatement (2026-08-02).
        const totalValue = beValues.some((v) => v?.totalValueAmount)
          ? beTotal
          : portfolio.totalValue

        return {
          ...portfolio,
          totalValue,
          coverage: mergeCoverage(beValues, myTotal ? [] : valuedIds, sharedIds),
          excluded: mergeExcluded(beValues),
          // A valuation that failed adds nothing, so the total has to say so.
          // The one answer for everything is there or the whole query has failed.
          notValued: (myTotal ? [] : valuedIds)
            .filter((_, i) => beValues[i] === null)
            .map(id => portfolios.find(p => p.id === id)?.name ?? 'this portfolio'),
          isLivePrices: prices.isLive,
          dataSource: 'backend' as const,
        }
      }

      // Demo mode: mock holdings + deterministic mock prices, no network.
      return {
        ...calculatePortfolio(),
        isLivePrices: false,
        dataSource: 'mock' as const,
      }
    },
    // Backend refreshes stored prices on its own schedule (~15 min); polling
    // faster than that is waste. Focus/reconnect refetches keep the page fresh.
    staleTime: 5 * 60 * 1000,
  })
}

/**
 * Get allocation data formatted for charts
 */
export function useAllocationChart(maxSlices = 10) {
  const { data: portfolio, ...rest } = usePortfolio()

  const chartData: AllocationSlice[] | undefined = portfolio
    ? getAllocationChartData(portfolio, maxSlices)
    : undefined

  return {
    data: chartData,
    portfolio,
    ...rest,
  }
}

/**
 * Get holdings sorted by specific criteria
 */
export function useHoldings(
  sortBy: 'value' | 'percentage' | 'change' = 'value',
  direction: 'asc' | 'desc' = 'desc'
) {
  const { data: portfolio, ...rest } = usePortfolio()

  const holdings = portfolio?.holdings.slice().sort((a, b) => {
    let comparison = 0
    switch (sortBy) {
      case 'value':
        comparison = a.value - b.value
        break
      case 'percentage':
        comparison = a.percentage - b.percentage
        break
      case 'change':
        // Not known is neither the largest nor the smallest: last either way.
        if (a.change24h === undefined || b.change24h === undefined) {
          return Number(a.change24h === undefined) - Number(b.change24h === undefined)
        }
        comparison = a.change24h - b.change24h
        break
    }
    return direction === 'desc' ? -comparison : comparison
  })

  // Per-asset target percentages (empty when the portfolio has no target rule).
  const targetByAssetId: Record<string, number> = {}
  portfolio?.allocations.forEach((a) => {
    targetByAssetId[a.assetId] = a.targetPercentage
  })

  return {
    data: holdings,
    totalValue: portfolio?.totalValue,
    isLivePrices: portfolio?.isLivePrices,
    targetByAssetId,
    ...rest,
  }
}

/**
 * Get allocation deviations from targets
 */
export function useAllocationTargets() {
  const { data: portfolio, ...rest } = usePortfolio()

  return {
    data: portfolio?.allocations,
    totalValue: portfolio?.totalValue,
    isLivePrices: portfolio?.isLivePrices,
    ...rest,
  }
}
