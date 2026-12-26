import { ApiError } from '@/lib/api/client'
import type { Account, Portfolio, PortfolioAccessLevel } from '@/lib/api/backend-types'

/** Somebody else's portfolio the reader was given access to. */
export const isShared = (p: Pick<Portfolio, 'access'>) => p.access === LEVEL_VIEW || p.access === LEVEL_EDIT

export const LEVEL_VIEW: PortfolioAccessLevel = 'PORTFOLIO_ACCESS_LEVEL_VIEW'
export const LEVEL_EDIT: PortfolioAccessLevel = 'PORTFOLIO_ACCESS_LEVEL_EDIT'

export const LEVELS: { value: PortfolioAccessLevel; label: string; means: string }[] = [
  { value: LEVEL_VIEW, label: 'Can view', means: 'Sees positions, income and spending, and changes nothing.' },
  { value: LEVEL_EDIT, label: 'Can edit', means: 'Sees the same, and changes target shares and the budget.' },
]
export const levelLabel = (level: PortfolioAccessLevel | undefined) =>
  LEVELS.find((l) => l.value === level)?.label ?? 'Unknown access'

/** Target shares and the budget: the owner's, and what an editor may change. */
export const mayEdit = (p: Pick<Portfolio, 'access'>) => !isShared(p) || p.access === LEVEL_EDIT

export const sharedBy = (p: Pick<Portfolio, 'ownerName'>) => (p.ownerName ? `Shared by ${p.ownerName}` : 'Shared with you')

/** Accounts of somebody else's portfolio, each with its owner: alone, "cash" would pass for the reader's own. */
export const guestAccounts = (p: Portfolio, accounts: Account[]): Account[] =>
  accounts.map((a) => ({ ...a, name: `${a.name} (${p.ownerName ?? 'somebody else'})`, portfolioId: p.id }))

/**
 * Where a portfolio counts for the reader. The server decides and sends the
 * marks; a backend that has none goes by the owner's flag alone.
 */
const byFlag = (p: Portfolio) => !isShared(p) && !p.excludedFromTotals
export const inTotal = (p: Portfolio) => (p.marks ? Boolean(p.marks.inTotal) : byFlag(p))
export const inRunway = (p: Portfolio) => (p.marks ? Boolean(p.marks.inRunway) : byFlag(p))

/** Whether the backend knows marks at all: it then sends them with every portfolio. */
export const knowsMarks = (portfolios: Portfolio[]) => portfolios.some((p) => p.marks !== undefined)

// --- Refusals ---

const codeOf = (error: unknown) =>
  error instanceof ApiError ? (error.response as { code?: string } | undefined)?.code : undefined

/** The backend has no such call: its router answers 404 without a Connect code. */
export const isMissingCall = (error: unknown) =>
  (error instanceof ApiError && error.status === 404 && !codeOf(error)) || codeOf(error) === 'unimplemented'

/**
 * For a figure asked for with no portfolio named. A backend up to 0.38 refuses
 * that and says the id is required; any other failure stays one.
 */
export function nullIfOnlyByPortfolio(error: unknown): null {
  if (codeOf(error) === 'invalid_argument' && (error as ApiError).message.includes('portfolio_id')) return null
  throw error
}

export const isNotFound = (error: unknown) => codeOf(error) === 'not_found'

/** What a refused read of one portfolio means to the reader. */
export function portfolioRefusal(error: Error): string {
  return isNotFound(error)
    ? 'this portfolio is not there or is no longer open to you. If it is somebody else\'s, its owner may have withdrawn your access.'
    : error.message
}
