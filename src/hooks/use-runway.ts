import { useQuery } from '@tanstack/react-query'
import { getRunway } from '@/lib/api/analytics-api'
import type { GetRunwayResponse } from '@/lib/api/backend-types'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoRunway } from '@/lib/mocks/runway'

/** How long the owner's liquid money lasts. Per owner, so no portfolio scope. */
export function useRunway() {
  return useQuery<GetRunwayResponse>({
    queryKey: ['runway'],
    queryFn: DEMO_MODE ? async () => demoRunway : getRunway,
    staleTime: 60 * 1000,
    // Holdings, accounts, syncs, merges and verdicts all move this figure, and
    // all are edited away from the dashboard. Asking on every mount covers them
    // without each write having to know about the runway.
    refetchOnMount: 'always',
  })
}
