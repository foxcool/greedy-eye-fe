'use client'

import { useQuery } from '@tanstack/react-query'
import { mockPrices } from '@/lib/mocks'
import { listSharedPortfolios } from '@/lib/api/access-api'
import { listPortfolios } from '@/lib/api/portfolio-api'
import { inTotal } from '@/lib/portfolios/access'
import { fetchPortfolioPriceMap, type PriceMapResult } from '@/lib/api/price-map'
import { USE_BACKEND } from '@/lib/config/data-source'

/**
 * Latest prices keyed by backend asset UUID and uppercase symbol.
 * Backend mode: derived from portfolio heatmaps (stored prices refreshed by
 * the backend scheduler) — only held assets have entries.
 * Demo mode: deterministic mock prices, no network.
 */
export function usePrices() {
  return useQuery<PriceMapResult>({
    queryKey: ['prices', USE_BACKEND ? 'backend' : 'mock'],
    queryFn: async () => {
      if (!USE_BACKEND) {
        return { prices: mockPrices, byPortfolio: {}, isLive: false }
      }
      // The same portfolios useInventory lists: a row there needs its price here.
      const [own, shared] = await Promise.all([listPortfolios(), listSharedPortfolios()])
      return fetchPortfolioPriceMap([...own, ...shared.portfolios.filter(inTotal)].map((p) => p.id))
    },
    // Matches the backend price refresh cadence (~15 min).
    staleTime: 5 * 60 * 1000,
  })
}
