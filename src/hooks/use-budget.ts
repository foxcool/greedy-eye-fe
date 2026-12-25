import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Portfolio } from '@/lib/api/backend-types'
import { setBudget } from '@/lib/api/portfolio-api'
import { calendarPeriod } from '@/lib/cashflow/period'
import { useAsset } from './use-assets'
import { useSpending } from './use-cashflow'
import { useRecheckAccess } from './use-portfolio-access'

/** What has gone out of a portfolio this month (UTC), in the currency of its budget. */
export function useBudgetMonth(portfolio: Portfolio) {
  const currencyId = portfolio.budgetCurrencyAssetId
  const month = calendarPeriod('month', new Date())
  const currency = useAsset(currencyId)
  const report = useSpending(portfolio.id, month, Boolean(currencyId), currencyId)
  return {
    month,
    // Reading this draws the bar again whenever the report is read again, changed or
    // not: a tab left open must not stay on the day, or in the month, it was opened.
    asOf: new Date(report.dataUpdatedAt),
    report: report.data,
    symbol: currency.data?.symbol || currency.data?.name,
    error: report.error ?? currency.error,
  }
}

/** Sets the budget of a portfolio; null removes it. */
export function useSetBudget(portfolioId: string) {
  const qc = useQueryClient()
  const recheck = useRecheckAccess()
  return useMutation({
    mutationFn: (budget: { monthlyAmount: string; currency: string } | null) => setBudget(portfolioId, budget),
    // Returned, so the write ends when the page shows the new budget. The runway
    // has a second figure that rests on it.
    onSuccess: () =>
      Promise.all(['portfolios', 'runway'].map((key) => qc.invalidateQueries({ queryKey: [key] }))),
    onError: recheck,
  })
}
