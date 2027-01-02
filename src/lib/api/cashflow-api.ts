// Cash flow reports of PortfolioService: /eye.v1.PortfolioService/<Method>.
import { apiClient } from './client'
import type {
  ConfirmSwapResponse,
  GetIncomeReportResponse,
  GetSpendingReportResponse,
  ListSwapCandidatesResponse,
} from './backend-types'
import { nullIfOnlyByPortfolio } from '@/lib/portfolios/access'

const RPC = (method: string) => `/eye.v1.PortfolioService/${method}`

// The currency is named for the reason getRunway names it: the UI prints
// dollars. from is inclusive, to is not. A budget is read in its own currency.

export async function getIncomeReport(
  scope: { portfolioId: string } | { accountId: string },
  from: string,
  to: string
): Promise<GetIncomeReportResponse> {
  return apiClient.post<GetIncomeReportResponse>(RPC('GetIncomeReport'), { ...scope, from, to, quoteAssetId: 'usd' })
}

/** Everything the reader counts in their runway, or null from a backend that reports on one portfolio at a time. */
export async function getMyIncomeReport(from: string, to: string): Promise<GetIncomeReportResponse | null> {
  return apiClient
    .post<GetIncomeReportResponse>(RPC('GetIncomeReport'), { from, to, quoteAssetId: 'usd' })
    .catch(nullIfOnlyByPortfolio)
}

// What the caller counts in their runway, or one portfolio they may read.
export async function getSpendingReport(
  from: string,
  to: string,
  portfolioId?: string,
  quoteAssetId = 'usd'
): Promise<GetSpendingReportResponse> {
  return apiClient.post<GetSpendingReportResponse>(RPC('GetSpendingReport'), {
    from,
    to,
    quoteAssetId,
    ...(portfolioId ? { portfolioId } : {}),
  })
}

// Outflows of the caller's own accounts that may have come back on another chain.
export async function listSwapCandidates(from: string, to: string): Promise<ListSwapCandidatesResponse> {
  return apiClient.post<ListSwapCandidatesResponse>(RPC('ListSwapCandidates'), { from, to, quoteAssetId: 'usd' })
}

// Records that an outflow came back as the arrival. Like mergeAssets it always
// says whether it plans or writes. Worth is compared in the currency the
// candidates were listed in.
export async function confirmSwap(input: {
  outflowEventId: string
  arrivalEventId: string
  dryRun: boolean
}): Promise<ConfirmSwapResponse> {
  return apiClient.post<ConfirmSwapResponse>(RPC('ConfirmSwap'), { ...input, quoteAssetId: 'usd' })
}
