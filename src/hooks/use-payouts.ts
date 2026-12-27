import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getUpcomingPayouts } from '@/lib/api/portfolio-api'
import type { GetUpcomingPayoutsResponse } from '@/lib/api/backend-types'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoPayouts } from '@/lib/mocks/payouts'
import { isNotFound } from '@/lib/portfolios/access'
import { usePortfolioScope } from '@/lib/portfolio-scope'
import { useRecheckAccess } from './use-portfolio-access'

/** What held papers are to pay in the coming days: of the portfolio in scope, or of the reader's total. */
export function usePayouts(days: number) {
  const { portfolioId } = usePortfolioScope()
  const query = useQuery<GetUpcomingPayoutsResponse>({
    queryKey: ['payouts', portfolioId ?? null, days],
    queryFn: DEMO_MODE ? async () => demoPayouts(days) : () => getUpcomingPayouts(portfolioId, days),
    // Schedules are read once a day; the quantity held is what moves, and writes
    // of positions refresh this themselves.
    staleTime: 5 * 60 * 1000,
  })
  const recheck = useRecheckAccess()
  const refused = isNotFound(query.error)
  useEffect(() => {
    if (refused) recheck()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per refusal, not per render
  }, [refused])
  return query
}
