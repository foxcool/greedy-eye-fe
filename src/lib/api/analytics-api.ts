// Connect-RPC endpoints for AnalyticsService.
// All methods use POST to /eye.v1.AnalyticsService/<Method>.
import { apiClient } from './client'
import type { GetHeatmapResponse, GetRunwayResponse, HeatmapGroupBy, HeatmapWindow } from './backend-types'

const RPC = (method: string) => `/eye.v1.AnalyticsService/${method}`

export interface HeatmapRequestOptions {
  groupBy?: HeatmapGroupBy
  window?: HeatmapWindow
  quoteAssetId?: string
  // One leaf per stored asset row instead of one per canonical asset.
  splitRows?: boolean
}

function heatmapBody(opts: HeatmapRequestOptions) {
  return {
    ...(opts.groupBy ? { groupBy: opts.groupBy } : {}),
    ...(opts.window ? { window: opts.window } : {}),
    ...(opts.quoteAssetId ? { quoteAssetId: opts.quoteAssetId } : {}),
    ...(opts.splitRows ? { splitRows: true } : {}),
  }
}

// One portfolio (scope_id = portfolio id).
export async function getPortfolioHeatmap(
  portfolioId: string,
  opts: HeatmapRequestOptions = {}
): Promise<GetHeatmapResponse> {
  return apiClient.post<GetHeatmapResponse>(RPC('GetHeatmap'), {
    scope: 'HEATMAP_SCOPE_PORTFOLIO',
    scopeId: portfolioId,
    ...heatmapBody(opts),
  })
}

// All caller's holdings across portfolios (no scope_id).
export async function getBalanceHeatmap(
  opts: HeatmapRequestOptions = {}
): Promise<GetHeatmapResponse> {
  return apiClient.post<GetHeatmapResponse>(RPC('GetHeatmap'), {
    scope: 'HEATMAP_SCOPE_BALANCE',
    ...heatmapBody(opts),
  })
}

// The caller's runway, over every portfolio kept in totals. The currency is
// named rather than left to the instance default because the UI prints dollars;
// calculatePortfolioValue does the same.
export async function getRunway(): Promise<GetRunwayResponse> {
  return apiClient.post<GetRunwayResponse>(RPC('GetRunway'), { quoteAssetId: 'usd' })
}
