// Connect-RPC endpoints for PortfolioService.
// All methods use POST to /eye.v1.PortfolioService/<Method>.
import { apiClient } from './client'
import { nullIfOnlyByPortfolio } from '@/lib/portfolios/access'
import type { Portfolio, Holding, Account, AccountHealthResponse, GetBurnResponse, GetUpcomingPayoutsResponse, PortfolioValueResponse, Provider } from './backend-types'

const RPC = (method: string) => `/eye.v1.PortfolioService/${method}`

// Connect JSON renders a FieldMask as comma-separated camelCase paths, which is
// exactly the shape of the keys a partial update already carries. Deriving the
// mask from the payload is what makes it impossible to forget: without one the
// backend used to write every field it knows, so an update that sent only
// `excluded` zeroed the holding's amount and decimals and detached it from its
// portfolio. The backend now rejects a mask-less update outright.
function maskOf(data: object): string {
  const paths = Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
  if (paths.length === 0) throw new Error('update requires at least one field')
  return paths.join(',')
}

// --- Portfolios ---

export async function listPortfolios(): Promise<Portfolio[]> {
  const res = await apiClient.post<{ portfolios?: Portfolio[] }>(RPC('ListPortfolios'), {
    pageSize: 500,
  })
  return res.portfolios ?? []
}

export async function createPortfolio(name: string, description?: string): Promise<Portfolio> {
  return apiClient.post<Portfolio>(RPC('CreatePortfolio'), {
    portfolio: { name, description },
  })
}

export async function updatePortfolio(
  id: string,
  data: Partial<Pick<Portfolio, 'name' | 'description'>>
): Promise<Portfolio> {
  return apiClient.post<Portfolio>(RPC('UpdatePortfolio'), {
    portfolio: { id, ...data },
    updateMask: maskOf(data),
  })
}

// The flag travels alone, under its own mask, like an account's disabled flag:
// false is a real value here and has to be named to be written.
export async function setPortfolioExcludedFromTotals(id: string, excluded: boolean): Promise<Portfolio> {
  return apiClient.post<Portfolio>(RPC('UpdatePortfolio'), {
    portfolio: { id, excludedFromTotals: excluded },
    updateMask: 'excludedFromTotals',
  })
}

export async function deletePortfolio(id: string): Promise<void> {
  await apiClient.post(RPC('DeletePortfolio'), { id })
}

export async function getPortfolio(id: string): Promise<Portfolio> {
  return apiClient.post<Portfolio>(RPC('GetPortfolio'), { id })
}

export async function calculatePortfolioValue(
  portfolioId: string,
  quoteAssetId = 'usd'
): Promise<PortfolioValueResponse> {
  return apiClient.post<PortfolioValueResponse>(RPC('CalculatePortfolioValue'), {
    portfolioId,
    quoteAssetId,
  })
}

/** Everything the reader counts in their total, or null from a backend that values one portfolio at a time. */
export async function calculateMyTotal(quoteAssetId = 'usd'): Promise<PortfolioValueResponse | null> {
  return apiClient
    .post<PortfolioValueResponse>(RPC('CalculatePortfolioValue'), { quoteAssetId })
    .catch(nullIfOnlyByPortfolio)
}

// --- Holdings ---

export interface ListHoldingsOptions {
  portfolioId?: string
  accountId?: string
  assetId?: string
  // The whole group: this canonical asset and every row linked to it.
  canonicalAssetId?: string
  // For readers that add holdings up across portfolios: leaves out the ones in
  // a portfolio flagged excludedFromTotals. The list is raw by default.
  omitExcludedFromTotals?: boolean
  // What the caller marked to count in their total, other people's portfolios
  // included. Not with portfolioId, and not with the flag above, which would
  // leave out a portfolio marked in spite of it.
  inMyTotal?: boolean
}

const HOLDINGS_PAGE_SIZE = 500
// Stops a token that never ends, not a large list.
const HOLDINGS_MAX_PAGES = 50

// Backend pages default to 20 rows — follow nextPageToken to fetch everything.
// Past the page limit it throws: callers add these rows up, and a sum over a cut
// list is too low without looking wrong.
export async function listHoldings(opts: ListHoldingsOptions = {}): Promise<Holding[]> {
  const all: Holding[] = []
  let pageToken: string | undefined
  for (let page = 0; page < HOLDINGS_MAX_PAGES; page++) {
    const body: Record<string, unknown> = { pageSize: HOLDINGS_PAGE_SIZE }
    if (opts.portfolioId) body['portfolioId'] = opts.portfolioId
    if (opts.accountId) body['accountId'] = opts.accountId
    if (opts.assetId) body['assetId'] = opts.assetId
    if (opts.canonicalAssetId) body['canonicalAssetId'] = opts.canonicalAssetId
    if (opts.omitExcludedFromTotals) body['omitExcludedFromTotals'] = true
    if (opts.inMyTotal) body['inMyTotal'] = true
    if (pageToken) body['pageToken'] = pageToken

    const res = await apiClient.post<{ holdings?: Holding[]; nextPageToken?: string }>(
      RPC('ListHoldings'),
      body
    )
    all.push(...(res.holdings ?? []))
    if (!res.nextPageToken) return all
    pageToken = res.nextPageToken
  }
  throw new Error(`more than ${HOLDINGS_MAX_PAGES * HOLDINGS_PAGE_SIZE} holdings: the list would be incomplete`)
}

export async function createHolding(data: {
  amount: string
  decimals: number
  assetId: string
  accountId: string
  portfolioId?: string
}): Promise<Holding> {
  return apiClient.post<Holding>(RPC('CreateHolding'), {
    holding: {
      amount: data.amount,
      decimals: data.decimals,
      assetId: data.assetId,
      accountId: data.accountId,
      portfolioId: data.portfolioId,
    },
  })
}

export async function updateHolding(
  id: string,
  data: Partial<Pick<Holding, 'amount' | 'decimals' | 'excluded'>>
): Promise<Holding> {
  return apiClient.post<Holding>(RPC('UpdateHolding'), {
    holding: { id, ...data },
    updateMask: maskOf(data),
  })
}

export async function deleteHolding(id: string): Promise<void> {
  await apiClient.post(RPC('DeleteHolding'), { id })
}

// --- Accounts ---

// The caller's own, or those of one portfolio they may read. In somebody else's
// portfolio an account has an id, a name and a type, and nothing else.
export async function listAccounts(portfolioId?: string): Promise<Account[]> {
  const res = await apiClient.post<{ accounts?: Account[] }>(RPC('ListAccounts'), {
    pageSize: 500,
    ...(portfolioId ? { portfolioId } : {}),
  })
  return res.accounts ?? []
}

// Computed on read by the backend from what its resolver, rate limiter and
// sweep already keep; there is nothing to page.
export async function getAccountHealth(): Promise<AccountHealthResponse> {
  return apiClient.post<AccountHealthResponse>(RPC('GetAccountHealth'), {})
}

export async function createAccount(input: {
  name: string
  type: Account['type']
  description?: string
  data?: Record<string, string>
  portfolioId?: string
  capabilities?: Account['capabilities']
  // Admin-only; the backend rejects it for non-admin users.
  systemScopes?: Account['systemScopes']
}): Promise<Account> {
  return apiClient.post<Account>(RPC('CreateAccount'), {
    account: {
      name: input.name,
      type: input.type,
      description: input.description,
      data: input.data,
      portfolioId: input.portfolioId || undefined,
      capabilities: input.capabilities,
      systemScopes: input.systemScopes,
    },
  })
}

export async function updateAccount(
  id: string,
  input: Partial<Pick<Account, 'name' | 'description' | 'type' | 'data' | 'portfolioId' | 'capabilities'>>
): Promise<Account> {
  return apiClient.post<Account>(RPC('UpdateAccount'), {
    account: { id, ...input },
    updateMask: maskOf(input),
  })
}

// System scopes are deliberately outside the default update mask on the
// backend; mutating them needs an explicit mask (camelCase in Connect JSON)
// and the admin role.
export async function updateSystemScopes(
  id: string,
  systemScopes: Account['systemScopes']
): Promise<Account> {
  return apiClient.post<Account>(RPC('UpdateAccount'), {
    account: { id, systemScopes },
    updateMask: 'systemScopes',
  })
}

// The flag travels alone, under its own mask: standing an account down is a
// gesture of its own, never a side effect of saving the form. The backend
// refuses it for manual accounts and clears the sweep's deferral when it moves.
export async function setAccountDisabled(id: string, disabled: boolean): Promise<Account> {
  return apiClient.post<Account>(RPC('UpdateAccount'), {
    account: { id, disabled },
    updateMask: 'disabled',
  })
}

// --- Burn ---

// What the caller spends a month: the observed average, the figure set by hand,
// and which of them applies. The currency is named for the reason getRunway
// names it.
//
// With a portfolio, that portfolio alone: the same for everybody who may read it.
export async function getBurn(portfolioId?: string): Promise<GetBurnResponse> {
  return apiClient.post<GetBurnResponse>(RPC('GetBurn'), {
    quoteAssetId: 'usd',
    ...(portfolioId ? { portfolioId } : {}),
  })
}

// --- Budget ---

// setBudget sets or changes what a portfolio is meant to spend in a month; null
// removes it, which the backend takes only as its own flag. currency is an asset
// UUID or a symbol.
export async function setBudget(
  portfolioId: string,
  budget: { monthlyAmount: string; currency: string } | null
): Promise<Portfolio> {
  return apiClient.post<Portfolio>(RPC('SetBudget'), { portfolioId, ...(budget ?? { remove: true }) })
}

// --- Providers ---

// listProviders describes the external services an account can be created
// against: which slug to name, whether a key and secret are wanted, which
// chains the provider reads, which plans it is metered under, and any extra
// field it cannot work without.
//
// It returns descriptions, never credentials, and the catalogue is identical
// for every caller. The point of asking the backend rather than keeping a list
// here is that a list here would be a second copy of the registry — and the
// two would drift the first time an adapter was added.
export async function listProviders(): Promise<Provider[]> {
  const res = await apiClient.post<{ providers?: Provider[] }>(RPC('ListProviders'), {})
  return res.providers ?? []
}

// cascade also removes the account's positions. Transaction history is never
// removed this way — the backend refuses the request instead.
export async function deleteAccount(id: string, cascade = false): Promise<void> {
  await apiClient.post(RPC('DeleteAccount'), { id, cascade })
}

export interface SyncAccountResponse {
  accountId: string
  assetsUpserted: number
  holdingsUpserted: number
  // protojson omits zero values: absent means none.
  positionsSkipped?: number
  holdingsZeroed?: number
  errors?: string[]
}

// A sync fans out to a provider per chain and then rewrites the account's
// positions: measured at ~22s for a heavy EVM wallet, against a client default
// of 10s. It also carries its own server-side deadline now, so a timeout here
// only means "stop waiting", never "stop the write".
export async function syncAccount(accountId: string): Promise<SyncAccountResponse> {
  return apiClient.post<SyncAccountResponse>(RPC('SyncAccount'), { accountId }, {
    // Deliberately longer than the backend's syncTimeout (3 min), so the
    // deadline that fires is the server's and the user sees its error rather
    // than a bare client abort.
    timeout: 210_000,
  })
}

// --- Payouts ---

// What the papers of one portfolio, or of the caller's total, are to pay from today on.
export async function getUpcomingPayouts(portfolioId: string | undefined, days: number): Promise<GetUpcomingPayoutsResponse> {
  return apiClient.post<GetUpcomingPayoutsResponse>(RPC('GetUpcomingPayouts'), {
    ...(portfolioId ? { portfolioId } : {}),
    days,
  })
}
