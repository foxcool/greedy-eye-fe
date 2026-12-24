// Access to a portfolio and personal marks: /eye.v1.PortfolioService/<Method>.
import { apiClient } from './client'
import { isShared } from '@/lib/portfolios/access'
import type {
  ListPortfolioAccessResponse,
  Portfolio,
  PortfolioAccessLevel,
  PortfolioInvitation,
  PortfolioInvitationPreview,
  PortfolioMarks,
} from './backend-types'

const RPC = (method: string) => `/eye.v1.PortfolioService/${method}`

export interface SharedPortfolios {
  portfolios: Portfolio[]
  /** Ids the reader marked to count that are closed to them, or opened anew since. */
  lostFromTotal: string[]
  lostFromRunway: string[]
}

// A backend without access does not know the field and answers with the caller's
// own portfolios; only those that say what access was given are somebody else's.
export async function listSharedPortfolios(): Promise<SharedPortfolios> {
  const res = await apiClient.post<{ portfolios?: Portfolio[]; lostFromTotal?: string[]; lostFromRunway?: string[] }>(
    RPC('ListPortfolios'),
    { sharedWithMe: true, pageSize: 500 }
  )
  return {
    portfolios: (res.portfolios ?? []).filter(isShared),
    lostFromTotal: res.lostFromTotal ?? [],
    lostFromRunway: res.lostFromRunway ?? [],
  }
}

/** A mark that is not named stays as it is. */
export async function setPortfolioMarks(portfolioId: string, marks: PortfolioMarks): Promise<PortfolioMarks> {
  return apiClient.post<PortfolioMarks>(RPC('SetPortfolioMarks'), { portfolioId, ...marks })
}

export async function listPortfolioAccess(portfolioId: string): Promise<ListPortfolioAccessResponse> {
  return apiClient.post<ListPortfolioAccessResponse>(RPC('ListPortfolioAccess'), { portfolioId })
}

export async function createInvitation(portfolioId: string, level: PortfolioAccessLevel): Promise<PortfolioInvitation> {
  return apiClient.post<PortfolioInvitation>(RPC('CreatePortfolioInvitation'), { portfolioId, level })
}

export async function withdrawInvitation(portfolioId: string): Promise<void> {
  await apiClient.post(RPC('WithdrawPortfolioInvitation'), { portfolioId })
}

export async function setAccessLevel(portfolioId: string, userId: string, level: PortfolioAccessLevel): Promise<void> {
  await apiClient.post(RPC('SetPortfolioAccessLevel'), { portfolioId, userId, level })
}

export async function revokeAccess(portfolioId: string, userId: string): Promise<void> {
  await apiClient.post(RPC('RevokePortfolioAccess'), { portfolioId, userId })
}

export async function giveUpAccess(portfolioId: string): Promise<void> {
  await apiClient.post(RPC('GiveUpPortfolioAccess'), { portfolioId })
}

export async function previewInvitation(code: string): Promise<PortfolioInvitationPreview> {
  return apiClient.post<PortfolioInvitationPreview>(RPC('PreviewPortfolioInvitation'), { code })
}

// adminAccessAcknowledged is the person's own answer; the backend refuses
// without it, and nothing here may fill it in.
export async function acceptInvitation(code: string, adminAccessAcknowledged: boolean): Promise<Portfolio> {
  return apiClient.post<Portfolio>(RPC('AcceptPortfolioInvitation'), { code, adminAccessAcknowledged })
}
