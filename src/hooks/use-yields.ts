import { useMemo } from 'react'
import { useQueries, useQuery, useQueryClient, type Query, type UseQueryOptions } from '@tanstack/react-query'
import { getYieldAlerts, getYieldRates } from '@/lib/api/assets-api'
import { ApiError } from '@/lib/api/client'
import type { GetYieldAlertsResponse, GetYieldRatesResponse, YieldKind } from '@/lib/api/backend-types'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoYieldAlerts, demoYieldRates } from '@/lib/mocks/yields'
import { isStillRead, mergeYields, NOT_REPORTED, type YieldsData } from '@/lib/yields/view'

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

// A publisher slow to answer after a backend restart is read on behind the answer.
// A cold read of the bonds takes two steps of up to 2.5 minutes, and the second
// starts only with a request that finds the first one done: hence the growing pauses.
// Each request may start a read anew, so a source that never comes is let go.
const MINUTE_MS = 60 * 1000
const REASK_PAUSES = [1, 1, 2, 4].map((minutes) => minutes * MINUTE_MS)

// By query, how many requests it had settled when its source was first found unread.
const unreadSince = new WeakMap<object, number>()

const settledOf = ({ state }: Query<GetYieldRatesResponse>) => state.dataUpdateCount + state.errorUpdateCount

function reaskAfter(query: Query<GetYieldRatesResponse>): number | false {
  const { data } = query.state
  if (!data?.sources?.some(isStillRead)) {
    unreadSince.delete(query)
    return false
  }
  const settled = settledOf(query)
  let since = unreadSince.get(query)
  // Past the last repeat only the reader or an ordinary refetch gets here: that is a new start.
  if (since === undefined || settled - since > REASK_PAUSES.length) since = settled
  unreadSince.set(query, since)
  return REASK_PAUSES[settled - since] ?? false
}

/** The source is still not read, and nobody asks for it any more. */
function hasGivenUp(query: Query<GetYieldRatesResponse> | undefined): boolean {
  const since = query && unreadSince.get(query)
  return since !== undefined && settledOf(query!) - since >= REASK_PAUSES.length
}

const ratesKey = (kinds: YieldKind[], size: string) => ['yields', 'rates', kinds, size]

/** minSizeUsd narrows pools only; empty means the instance's own setting. */
export function useYieldRates(minSizeUsd = ''): YieldsData {
  const cache = useQueryClient().getQueryCache()
  const sizeFor = (kinds: YieldKind[]) => (kinds === POOLS ? minSizeUsd : '')
  const results = useQueries({
    queries: PARTS.map((kinds): UseQueryOptions<GetYieldRatesResponse> => {
      const size = sizeFor(kinds)
      return {
        queryKey: ratesKey(kinds, size),
        queryFn: () => (DEMO_MODE ? demoYieldRates(kinds, size) : getYieldRates(kinds, size || undefined)),
        staleTime: YIELDS_STALE_MS,
        gcTime: YIELDS_STALE_MS,
        // Each answer speaks for its own sources. The timer does not ask from a hidden tab.
        refetchInterval: reaskAfter,
      }
    }),
  })
  const givenUp = PARTS.map((kinds) => hasGivenUp(cache.find({ queryKey: ratesKey(kinds, sizeFor(kinds)), exact: true })))
  const data = mergeYields(
    results.map((r, i) => ({
      kinds: PARTS[i],
      data: r.data,
      pending: r.isPending,
      error: r.error?.message,
      givenUp: givenUp[i],
    }))
  )
  const left = results.filter((_, i) => givenUp[i])
  // Read whether or not anything is left: a repeat of the same answer must still draw the page anew.
  const asking = results.map((r) => r.isFetching).some((fetching, i) => fetching && givenUp[i])
  if (left.length === 0) return data
  // A second press joins the request under way.
  return { ...data, asking, askAgain: () => left.forEach((r) => void r.refetch({ cancelRefetch: false })) }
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
