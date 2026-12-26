/**
 * Portfolio / balance heatmap data hooks.
 *
 * Backend mode: AnalyticsService.GetHeatmap (tile size = holding value,
 * color = price change % over the window). PORTFOLIO scopes to one portfolio,
 * BALANCE spans all the caller's holdings across portfolios.
 * Demo mode: nodes are derived from the mock portfolio summary with a
 * deterministic fake change per symbol — fake numbers stay demo-only. The
 * demo has no real accounts/portfolios, so both hooks render the same flat
 * aggregate and grouping is a no-op (the card hides its group toggles).
 */

import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isNotFound } from '@/lib/portfolios/access'
import { useRecheckAccess } from './use-portfolio-access'
import { getPortfolioHeatmap, getBalanceHeatmap } from '@/lib/api/analytics-api'
import type { GetHeatmapResponse, HeatmapGroupBy, HeatmapWindow } from '@/lib/api/backend-types'
import { USE_BACKEND, DEMO_MODE } from '@/lib/config/data-source'
import { usePortfolioScope } from '@/lib/portfolio-scope'
import { usePortfolio } from './use-portfolio'

export interface HeatmapOptions {
  groupBy?: HeatmapGroupBy
  window?: HeatmapWindow
}

// Demo change % for a tile. 24h is the holding's own change24h, the number the
// portfolio total is computed from, so the tiles and the total cannot disagree.
// The longer windows have no mock source and get a deterministic pseudo value
// in [-6, +6), stable across reloads.
export function demoChange(symbol: string, window: HeatmapWindow, change24h: number): number {
  if (window === 'HEATMAP_WINDOW_24H') return change24h
  let hash = 0
  for (const ch of symbol + window) {
    hash = (hash * 31 + ch.charCodeAt(0)) | 0
  }
  // JS % keeps the sign of the dividend: a negative hash used to stretch the
  // range down to -18.
  return (((hash % 1200) + 1200) % 1200) / 100 - 6
}

export interface HeatmapResult {
  data?: GetHeatmapResponse
  isLoading: boolean
  error: Error | null
}

// Builds a flat demo heatmap from the (already cached) mock portfolio summary.
function useDemoHeatmap(window: HeatmapWindow): HeatmapResult {
  const summary = usePortfolio()
  const holdings = summary.data?.holdings ?? []
  const data: GetHeatmapResponse = {
    quoteAssetId: 'USD',
    nodes: holdings
      .filter(h => h.value > 0)
      .map(h => ({
        id: h.assetId,
        label: h.symbol,
        size: h.value,
        colorValue: demoChange(h.symbol, window, h.change24h ?? 0),
        assetId: h.assetId,
        byLiquidity: [{ liquidity: 'liquid', size: h.value }],
      })),
  }
  return { data, isLoading: summary.isLoading, error: summary.error }
}

export function usePortfolioHeatmap(options: HeatmapOptions = {}): HeatmapResult {
  const { portfolioId } = usePortfolioScope()
  const { groupBy, window = 'HEATMAP_WINDOW_24H' } = options

  const backendQuery = useQuery<GetHeatmapResponse>({
    queryKey: ['heatmap', 'portfolio', portfolioId, groupBy, window],
    queryFn: () => getPortfolioHeatmap(portfolioId!, { groupBy, window }),
    enabled: USE_BACKEND && !!portfolioId,
    staleTime: 60 * 1000,
  })
  const recheck = useRecheckAccess()
  const refused = isNotFound(backendQuery.error)
  useEffect(() => {
    if (refused) recheck()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per refusal, not per render
  }, [refused])

  const demo = useDemoHeatmap(window)
  if (!DEMO_MODE) {
    return { data: backendQuery.data, isLoading: backendQuery.isLoading, error: backendQuery.error }
  }
  return demo
}

// All holdings across every portfolio (portfolios list page).
export function useBalanceHeatmap(options: HeatmapOptions = {}): HeatmapResult {
  const { groupBy, window = 'HEATMAP_WINDOW_24H' } = options

  const backendQuery = useQuery<GetHeatmapResponse>({
    queryKey: ['heatmap', 'balance', groupBy, window],
    queryFn: () => getBalanceHeatmap({ groupBy, window }),
    enabled: USE_BACKEND,
    staleTime: 60 * 1000,
  })

  // Unscoped usePortfolio() already aggregates across portfolios in demo mode.
  const demo = useDemoHeatmap(window)
  if (!DEMO_MODE) {
    return { data: backendQuery.data, isLoading: backendQuery.isLoading, error: backendQuery.error }
  }
  return demo
}
