import { apiClient } from './client'
import type {
  Asset,
  AssetPricingStatus,
  AssetRiskFlag,
  GetYieldAlertsResponse,
  GetYieldRatesResponse,
  IdentityVerdict,
  LinkedAsset,
  MacroSeries,
  RiskActionHint,
  RiskFlagKind,
  StoredPrice,
  YieldKind,
} from './backend-types'

const RPC = (method: string) => `/eye.v1.MarketDataService/${method}`

// --- Assets ---

// The server caps an id list per request.
const MAX_IDS_PER_REQUEST = 1000

// External-ref namespaces every asset list loads. A list row links the asset to
// CoinGecko only through its bound coin id — a symbol is not an identity — and
// the backend loads the refs of a whole page in one read, so asking costs no
// request per row. On-chain refs are not asked for: a row shows the contract
// from its tag.
const LIST_REF_SOURCES = ['coingecko']

// The catalogue is never paged into the browser: an asset read either names
// its ids (listAssetsByIds) or is one page of a search (searchAssets).
//
// listAssetsByIds reads exactly the named assets, in requests the server accepts.
// An empty list asks for nothing — it must not fall through to "no filter",
// which would page the whole catalogue in.
export async function listAssetsByIds(ids: string[]): Promise<Asset[]> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  const chunks: string[][] = []
  for (let i = 0; i < unique.length; i += MAX_IDS_PER_REQUEST) {
    chunks.push(unique.slice(i, i + MAX_IDS_PER_REQUEST))
  }
  const pages = await Promise.all(
    chunks.map((chunk) =>
      apiClient
        .post<{ assets?: Asset[] }>(RPC('ListAssets'), {
          ids: chunk,
          pageSize: chunk.length,
          refSources: LIST_REF_SOURCES,
        })
        .then((res) => res.assets ?? [])
    )
  )
  return pages.flat()
}

export interface AssetSearchPage {
  assets: Asset[]
  // More matched than one page carries: the reader should narrow the search
  // rather than be handed thousands of rows.
  truncated: boolean
}

// searchAssets is ONE page of a server-side search — never a loop to the end.
export async function searchAssets(opts: {
  query?: string
  identityVerdict?: IdentityVerdict
  pageSize: number
}): Promise<AssetSearchPage> {
  const body: Record<string, unknown> = { pageSize: opts.pageSize, refSources: LIST_REF_SOURCES }
  if (opts.query) body['query'] = opts.query
  if (opts.identityVerdict) body['identityVerdict'] = opts.identityVerdict
  const res = await apiClient.post<{ assets?: Asset[]; nextPageToken?: string }>(RPC('ListAssets'), body)
  return { assets: res.assets ?? [], truncated: Boolean(res.nextPageToken) }
}

// getAsset is the only RPC that loads every external ref and the risk flags. The
// list reads above load the LIST_REF_SOURCES refs alone, and no other read
// loads any — so a view that shows bindings or risk has to fetch through here.
export async function getAsset(id: string): Promise<Asset> {
  return apiClient.post<Asset>(RPC('GetAsset'), { id })
}

// setAssetVerdict records a human identity verdict; it is terminal — the
// automated scorer never overwrites it. Admin-only on the backend.
export async function setAssetVerdict(
  assetId: string,
  verdict: Exclude<IdentityVerdict, 'unknown'>
): Promise<Asset> {
  return apiClient.post<Asset>(RPC('SetAssetVerdict'), { assetId, verdict })
}

export async function createAsset(data: {
  id: string
  name: string
  type: Asset['type']
  symbol?: string
  tags?: string[]
}): Promise<Asset> {
  return apiClient.post<Asset>(RPC('CreateAsset'), {
    asset: {
      id: data.id,
      name: data.name,
      type: data.type,
      symbol: data.symbol,
      tags: data.tags ?? [],
    },
  })
}

export async function updateAsset(
  id: string,
  data: Partial<Pick<Asset, 'name' | 'type' | 'symbol' | 'tags'>>
): Promise<Asset> {
  return apiClient.post<Asset>(RPC('UpdateAsset'), {
    asset: { id, ...data },
  })
}

export async function deleteAsset(id: string): Promise<void> {
  await apiClient.post(RPC('DeleteAsset'), { id })
}

// --- Merge (fold a duplicate catalogue row into the asset it duplicates) ---

// What a merge moved or would move. The wire carries int64 counts as strings
// and leaves zero counts out, so every field arrives here as a number.
export interface MergePlan {
  dryRun: boolean
  holdingsMoved: number
  ledgerLegsMoved: number
  pricesMoved: number
  pricesDropped: number
  externalRefsMoved: number
  riskFlagsMoved: number
  rulesRewritten: number
}

type MergeWire = Partial<Record<Exclude<keyof MergePlan, 'dryRun'>, string>> & { dryRun?: boolean }

// mergeAssets folds source into target; source is deleted. Admin-only and
// irreversible, so the backend only plans unless dryRun is false — and this
// always says which, never leaning on the server default. The symbols are the
// ones the caller showed: the backend refuses when a row has changed since.
export async function mergeAssets(input: {
  source: Pick<Asset, 'id' | 'symbol'>
  target: Pick<Asset, 'id' | 'symbol'>
  dryRun: boolean
}): Promise<MergePlan> {
  const res = await apiClient.post<MergeWire>(RPC('MergeAssets'), {
    sourceId: input.source.id,
    targetId: input.target.id,
    expectedSourceSymbol: input.source.symbol ?? '',
    expectedTargetSymbol: input.target.symbol ?? '',
    dryRun: input.dryRun,
  })
  const n = (v?: string) => Number(v ?? 0)
  return {
    dryRun: Boolean(res.dryRun),
    holdingsMoved: n(res.holdingsMoved),
    ledgerLegsMoved: n(res.ledgerLegsMoved),
    pricesMoved: n(res.pricesMoved),
    pricesDropped: n(res.pricesDropped),
    externalRefsMoved: n(res.externalRefsMoved),
    riskFlagsMoved: n(res.riskFlagsMoved),
    rulesRewritten: n(res.rulesRewritten),
  }
}

// --- Link (group rows of one real asset, without merging them) ---

export interface LinkPlan {
  // False when the link already exists: nothing was or would be written.
  changed: boolean
  asset?: LinkedAsset
  underlying?: LinkedAsset
}

// linkAsset points a row at the canonical asset it is the same real thing as.
// Admin-only. Like mergeAssets it always says whether it plans or writes.
export async function linkAsset(input: {
  assetId: string
  underlyingAssetId: string
  dryRun: boolean
}): Promise<LinkPlan> {
  const res = await apiClient.post<Partial<LinkPlan>>(RPC('LinkAsset'), input)
  return { ...res, changed: Boolean(res.changed) }
}

export interface UnlinkPlan {
  // False when the asset had no link: nothing was or would be written.
  changed: boolean
  previousUnderlyingAssetId?: string
}

export async function unlinkAsset(input: { assetId: string; dryRun: boolean }): Promise<UnlinkPlan> {
  const res = await apiClient.post<Partial<UnlinkPlan>>(RPC('UnlinkAsset'), input)
  return { ...res, changed: Boolean(res.changed) }
}

// --- Risk flags (identity axis 2) ---

export interface AddRiskFlagInput {
  assetId: string
  kind: RiskFlagKind
  note?: string
  actionHint?: RiskActionHint
  // REQUIRED, ISO datetime. The backend rejects a flag without it: a risk that
  // never expires stops being read at all.
  reviewAt: string
}

export async function addAssetRiskFlag(input: AddRiskFlagInput): Promise<AssetRiskFlag> {
  return apiClient.post<AssetRiskFlag>(RPC('AddAssetRiskFlag'), input)
}

// Flags accumulate rather than replace, so removing one is its own call.
export async function deleteAssetRiskFlag(assetId: string, id: string): Promise<void> {
  await apiClient.post(RPC('DeleteAssetRiskFlag'), { assetId, id })
}

// deleteAssetExternalRef detaches one binding from an asset. Admin-only on the
// backend. Both sides are sent on purpose: the server deletes only when the ref
// still belongs to this asset, so a stale card cannot detach a contract that was
// rebound elsewhere in the meantime.
export async function deleteAssetExternalRef(assetId: string, id: string): Promise<void> {
  await apiClient.post(RPC('DeleteAssetExternalRef'), { assetId, id })
}

// --- Prices ---

export async function getLatestPrice(assetId: string, baseAssetId = 'usd'): Promise<StoredPrice> {
  return apiClient.post<StoredPrice>(RPC('GetLatestPrice'), { assetId, baseAssetId })
}

// getPricingStatus answers "what has asking about this asset produced" without
// the cap the valuation coverage list carries: the coverage report lists at most
// 50 unpriced holdings while counting them all, so on a synced wallet a given
// position is usually outside the sample and its reason goes undisclosed. This
// asks about the assets in hand instead.
//
// Assets never asked about come back absent, not empty — the caller has to read
// a missing entry as "no source has ever been asked", which is why this returns
// the array as given rather than filling gaps.
export async function getPricingStatus(assetIds: string[]): Promise<AssetPricingStatus[]> {
  if (assetIds.length === 0) return []
  const res = await apiClient.post<{ statuses?: AssetPricingStatus[] }>(
    RPC('GetPricingStatus'),
    { assetIds }
  )
  return res.statuses ?? []
}

export async function fetchExternalPrices(assetIds: string[]): Promise<{
  pricesFetched: number
  pricesStored: number
  errors: string[]
}> {
  return apiClient.post(RPC('FetchExternalPrices'), { assetIds })
}

export interface ListPriceHistoryOptions {
  from?: string // ISO datetime
  to?: string // ISO datetime
  sourceId?: string
  pageSize?: number
}

const PRICE_HISTORY_DEFAULT_PAGE_SIZE = 500
// Stops a token that never ends, not a large range.
const PRICE_HISTORY_MAX_PAGES = 50

// Stored price history for one asset, oldest-to-newest as returned by the backend.
// Follows nextPageToken to gather the full requested range, throwing past the page
// limit instead of silently returning a truncated series.
export async function listPriceHistory(
  assetId: string,
  baseAssetId = 'usd',
  opts: ListPriceHistoryOptions = {}
): Promise<StoredPrice[]> {
  const all: StoredPrice[] = []
  const pageSize = opts.pageSize ?? PRICE_HISTORY_DEFAULT_PAGE_SIZE
  let pageToken: string | undefined
  for (let page = 0; page < PRICE_HISTORY_MAX_PAGES; page++) {
    const body: Record<string, unknown> = {
      assetId,
      baseAssetId,
      pageSize,
    }
    if (opts.from) body['from'] = opts.from
    if (opts.to) body['to'] = opts.to
    if (opts.sourceId) body['sourceId'] = opts.sourceId
    if (pageToken) body['pageToken'] = pageToken

    const res = await apiClient.post<{ prices?: StoredPrice[]; nextPageToken?: string }>(
      RPC('ListPriceHistory'),
      body
    )
    all.push(...(res.prices ?? []))
    if (!res.nextPageToken) return all
    pageToken = res.nextPageToken
  }
  throw new Error(
    `more than ${PRICE_HISTORY_MAX_PAGES * pageSize} price points: the list would be incomplete`
  )
}

// --- Macro (policy rates) ---

// getMacroRates reads every series the backend supports. A series whose source
// cannot answer comes back unavailable with a reason; the call itself does not
// fail for it.
export async function getMacroRates(): Promise<MacroSeries[]> {
  const res = await apiClient.post<{ series?: MacroSeries[] }>(RPC('GetMacroRates'), {})
  return res.series ?? []
}

// --- Yields ---

// A cold read goes to the publishers: the backend gives bonds up to 2.5 minutes
// and the exchange's terms as much again. Longer than both, so that the error
// shown is the server's rather than a client abort.
const YIELDS_TIMEOUT_MS = 310_000

// getYieldRates reads the named kinds. minSizeUsd narrows pools only; without it
// the instance's own setting applies. A source that cannot answer is reported in
// the response and does not fail the call.
export async function getYieldRates(kinds: YieldKind[], minSizeUsd?: string): Promise<GetYieldRatesResponse> {
  const body: Record<string, unknown> = { kinds }
  if (minSizeUsd) body['minSizeUsd'] = minSizeUsd
  return apiClient.post<GetYieldRatesResponse>(RPC('GetYieldRates'), body, { timeout: YIELDS_TIMEOUT_MS })
}

// getYieldAlerts lists the open events and those raised in the last 30 days that
// are over, with the last check of every watched pool.
export async function getYieldAlerts(): Promise<GetYieldAlertsResponse> {
  return apiClient.post<GetYieldAlertsResponse>(RPC('GetYieldAlerts'), { includeEnded: true })
}
