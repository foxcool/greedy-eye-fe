import { useQuery } from '@tanstack/react-query'
import { getIncomeReport, getMyIncomeReport, getSpendingReport } from '@/lib/api/cashflow-api'
import type { GetIncomeReportResponse, GetSpendingReportResponse } from '@/lib/api/backend-types'
import { incomeScopes } from '@/lib/cashflow/view'
import type { Period } from '@/lib/cashflow/period'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoAccounts, demoHealth, demoIncome, demoSpending } from '@/lib/mocks/cashflow'
import { useAccountHealth, useAccounts } from './use-accounts'
import { useReadablePortfolios } from './use-portfolio-access'

/**
 * The income reports of one portfolio, or of everything the reader counts in
 * their runway when none is named: that is one report, or, from a backend up to
 * 0.38, one per portfolio and account. One failed report fails the whole: a sum
 * over the rest would be too low without looking wrong.
 */
export function useIncome(portfolioId: string | undefined, { from, to }: Period) {
  const portfolios = useReadablePortfolios()
  const accounts = useAccounts()
  const health = useAccountHealth()
  const ready = DEMO_MODE || (portfolios.data !== undefined && accounts.data !== undefined)
  const scopes = ready && !DEMO_MODE ? incomeScopes(portfolioId, portfolios.data!, accounts.data!) : []

  const reports = useQuery<GetIncomeReportResponse[]>({
    queryKey: ['cashflow', 'income', scopes, from, to],
    queryFn: DEMO_MODE
      ? async () => [demoIncome(from, to)]
      : async () => {
          const mine = portfolioId ? null : await getMyIncomeReport(from, to)
          return mine ? [mine] : Promise.all(scopes.map((scope) => getIncomeReport(scope, from, to)))
        },
    enabled: ready,
  })
  return {
    /** Whether it is known what may be asked of the backend. */
    loaded: ready || portfolios.error !== null,
    reports: reports.data,
    portfolios: DEMO_MODE ? [] : (portfolios.data ?? []),
    marksKnown: !DEMO_MODE && portfolios.marksKnown,
    accounts: DEMO_MODE ? demoAccounts : (accounts.data ?? []),
    // A failed refetch keeps the last data, which may no longer be true.
    health: DEMO_MODE ? demoHealth : health.isError ? undefined : health.data,
    healthError: DEMO_MODE ? undefined : health.error?.message,
    error: (DEMO_MODE ? undefined : (portfolios.error ?? accounts.error)) ?? reports.error,
  }
}

export function useSpending(portfolioId: string | undefined, { from, to }: Period, enabled = true, quoteAssetId = 'usd') {
  return useQuery<GetSpendingReportResponse>({
    queryKey: ['cashflow', 'spending', portfolioId ?? null, from, to, quoteAssetId],
    enabled: DEMO_MODE || enabled,
    queryFn: DEMO_MODE ? async () => demoSpending(from, to) : () => getSpendingReport(from, to, portfolioId, quoteAssetId),
  })
}
