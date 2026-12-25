// Cash flow reports of PortfolioService: /eye.v1.PortfolioService/<Method>.
import { apiClient } from './client'
import type { GetIncomeReportResponse, GetSpendingReportResponse } from './backend-types'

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
