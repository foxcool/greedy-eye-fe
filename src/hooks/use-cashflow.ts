import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  classifyAsSpending,
  confirmSwap,
  getIncomeReport,
  getMyIncomeReport,
  getSpendingReport,
  listExpenseCategories,
  listSwapCandidates,
} from '@/lib/api/cashflow-api'
import type { GetIncomeReportResponse, GetSpendingReportResponse } from '@/lib/api/backend-types'
import { swapSpan } from '@/lib/cashflow/swaps'
import { incomeScopes } from '@/lib/cashflow/view'
import type { Period } from '@/lib/cashflow/period'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoAccounts, demoHealth, demoIncome, demoSpending } from '@/lib/mocks/cashflow'
import { isMissingCall } from '@/lib/portfolios/access'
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

/**
 * The reader's own outflows that may have come back on another chain, of the
 * period and of the months the burn averages over, so that the list has what
 * either figure counts. Null from a backend that cannot tell.
 */
export function useSwapCandidates(period: Period, enabled: boolean) {
  const { from, to } = swapSpan(period, new Date())
  return useQuery({
    queryKey: ['cashflow', 'swaps', from, to],
    enabled: !DEMO_MODE && enabled,
    queryFn: () =>
      listSwapCandidates(from, to).catch((error) => {
        if (isMissingCall(error)) return null
        throw error
      }),
  })
}

/** What confirming would do. Not cached past the dialog: an old plan is no evidence about the ledger now. */
export function usePlanSwap(outflowEventId: string, arrivalEventId: string | undefined) {
  return useQuery({
    queryKey: ['swap-plan', outflowEventId, arrivalEventId],
    queryFn: () => confirmSwap({ outflowEventId, arrivalEventId: arrivalEventId!, dryRun: true }),
    enabled: Boolean(arrivalEventId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
}

/** What recording the outflow as spending would do; as fresh as the plan of a swap. */
export function usePlanSpending(eventId: string, categoryId: string | undefined) {
  return useQuery({
    queryKey: ['swap-plan', 'spending', eventId, categoryId],
    queryFn: () => classifyAsSpending({ eventId, categoryId: categoryId!, dryRun: true }),
    enabled: Boolean(categoryId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
}

export function useExpenseCategories() {
  return useQuery({ queryKey: ['expense-categories'], queryFn: listExpenseCategories })
}

/**
 * An answer about a possible swap. It changes the spending or what of it is in
 * doubt, so the reports, budgets and the runway are stale. After an error too: the
 * write may have gone through with its answer lost, or the ledger has changed
 * meanwhile, and then the plan is no longer one to write by.
 */
function useSwapAnswer<I, O>(mutationFn: (input: I) => Promise<O>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onError: () => {
      qc.invalidateQueries({ queryKey: ['swap-plan'] })
    },
    onSettled: () => {
      for (const key of ['cashflow', 'runway']) qc.invalidateQueries({ queryKey: [key] })
    },
  })
}

export function useConfirmSwap() {
  return useSwapAnswer((input: { outflowEventId: string; arrivalEventId: string }) =>
    confirmSwap({ ...input, dryRun: false })
  )
}

/**
 * Records an outflow of the list over `span` as spending. The backend takes the
 * write over any earlier answer without a word: a swap confirmed meanwhile would
 * lose its arrival, another category would be replaced. So the list is asked, past
 * the cache, right before the write.
 *
 * shortcut: an answer given between the two requests is still lost; only the
 * backend can refuse that (personal-c1r3d).
 */
export function useRecordSpending(span: { from: string; to: string }) {
  return useSwapAnswer(async (input: { eventId: string; categoryId: string }) => {
    const { candidates = [] } = await listSwapCandidates(span.from, span.to).catch((error: Error) => {
      throw new Error(`whether it was answered meanwhile could not be checked (${error.message}). Nothing was written.`)
    })
    if (!candidates.some((c) => c.outflow.eventId === input.eventId)) {
      throw new Error('it is no longer among the possible swaps, so it was answered meanwhile. Nothing was written.')
    }
    return classifyAsSpending({ ...input, dryRun: false })
  })
}
