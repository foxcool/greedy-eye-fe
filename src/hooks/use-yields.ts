import { useMemo } from 'react'
import { useQueries, useQuery, type UseQueryOptions } from '@tanstack/react-query'
import { getYieldAlerts, getYieldRates } from '@/lib/api/assets-api'
import { ApiError } from '@/lib/api/client'
import type { GetYieldAlertsResponse, GetYieldRatesResponse, YieldKind } from '@/lib/api/backend-types'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoYieldAlerts, demoYieldRates } from '@/lib/mocks/yields'
import { mergeYields, NOT_REPORTED, type YieldsData } from '@/lib/yields/view'

// The backend re-reads the publishers every three hours, so asking more often
// than this returns the same answer. gcTime as in use-macro-rates.
const YIELDS_STALE_MS = 30 * 60 * 1000

// One request per group of publishers: the bond broker can take minutes on a
// cold read and must not hold back the pools.
const PARTS: YieldKind[][] = [
  ['YIELD_KIND_STABLECOIN', 'YIELD_KIND_LIQUID_STAKING'],
  ['YIELD_KIND_US_TREASURY'],
  ['YIELD_KIND_MONEY_MARKET', 'YIELD_KIND_OFZ', 'YIELD_KIND_CORPORATE_BOND'],
]
const POOLS = PARTS[0]

/** minSizeUsd narrows pools only; empty means the instance's own setting. */
export function useYieldRates(minSizeUsd = ''): YieldsData {
  const results = useQueries({
    queries: PARTS.map((kinds): UseQueryOptions<GetYieldRatesResponse> => {
      const size = kinds === POOLS ? minSizeUsd : ''
      return {
        queryKey: ['yields', 'rates', kinds, size],
        queryFn: () => (DEMO_MODE ? demoYieldRates(kinds, size) : getYieldRates(kinds, size || undefined)),
        staleTime: YIELDS_STALE_MS,
        gcTime: YIELDS_STALE_MS,
      }
    }),
  })
  return mergeYields(
    results.map((r, i) => ({ kinds: PARTS[i], data: r.data, pending: r.isPending, error: r.error?.message }))
  )
}

export interface YieldAlertsResult {
  data?: GetYieldAlertsResponse
  loading?: boolean
  error?: string
}

export function useYieldAlerts(): YieldAlertsResult {
  const { data, isPending, error } = useQuery<GetYieldAlertsResponse>({
    queryKey: ['yields', 'alerts'],
    queryFn: DEMO_MODE ? async () => demoYieldAlerts : getYieldAlerts,
    staleTime: YIELDS_STALE_MS,
    gcTime: YIELDS_STALE_MS,
  })
  // The rates came before the events: v0.36.0 answers one and has no route for the other.
  const missing = error instanceof ApiError && error.status === 404
  return useMemo(
    () => ({ data, loading: isPending, error: missing ? NOT_REPORTED : error?.message }),
    [data, isPending, error, missing]
  )
}
