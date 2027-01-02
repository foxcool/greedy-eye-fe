// Types matching the greedy-eye backend proto definitions.
// Timestamps are ISO 8601 strings in JSON responses.

export type AccountType =
  | 'ACCOUNT_TYPE_UNSPECIFIED'
  | 'ACCOUNT_TYPE_WALLET'
  | 'ACCOUNT_TYPE_EXCHANGE'
  | 'ACCOUNT_TYPE_BANK'
  | 'ACCOUNT_TYPE_BROKER'
  | 'ACCOUNT_TYPE_SERVICE'
  | 'ACCOUNT_TYPE_MANUAL'

// Named operations account credentials allow (mirrors the backend capability matrix).
export type AccountCapability =
  | 'portfolio_sync'
  | 'trading'
  | 'market_data'
  | 'onchain_lookup'
  | 'manual_positions'

// How a holding or transaction entered the system. Server-stamped at creation.
export type ProvenanceSource =
  | 'PROVENANCE_SOURCE_UNSPECIFIED'
  | 'PROVENANCE_SOURCE_SYNC'
  | 'PROVENANCE_SOURCE_MANUAL'
  | 'PROVENANCE_SOURCE_LLM_IMPORT'

export type AssetType =
  | 'ASSET_TYPE_UNSPECIFIED'
  | 'ASSET_TYPE_CRYPTOCURRENCY'
  | 'ASSET_TYPE_STOCK'
  | 'ASSET_TYPE_BOND'
  | 'ASSET_TYPE_COMMODITY'
  | 'ASSET_TYPE_FOREX'
  | 'ASSET_TYPE_FUND'

export interface Portfolio {
  id: string
  userId: string
  name: string
  description?: string
  // Kept out of every figure that crosses portfolios — a paper model next to
  // real money. Absent on the wire when false.
  excludedFromTotals?: boolean
  // Set on a portfolio of somebody else the caller was given access to.
  access?: PortfolioAccessLevel
  // Its owner, on such a portfolio. Backends before the field do not send it.
  ownerName?: string
  // Where it counts for the caller. From ListPortfolios only; absent altogether
  // from a backend without marks.
  marks?: PortfolioMarks
  // What it is meant to spend in a calendar month (UTC): a plain decimal in units
  // of the currency. Both absent when there is none, and from a backend without
  // budgets. Written by SetBudget only.
  budgetAmount?: string
  budgetCurrencyAssetId?: string
  createdAt: string
  updatedAt: string
}

export type PortfolioAccessLevel =
  | 'PORTFOLIO_ACCESS_LEVEL_UNSPECIFIED'
  | 'PORTFOLIO_ACCESS_LEVEL_VIEW'
  | 'PORTFOLIO_ACCESS_LEVEL_EDIT'

export interface PortfolioMarks {
  inTotal?: boolean
  // The runway and all it is made of: liquidity, spending, burn, income.
  inRunway?: boolean
}

export interface PortfolioGuest {
  userId: string
  name?: string
  level?: PortfolioAccessLevel
  acceptedAt?: string
}

export interface ListPortfolioAccessResponse {
  guests?: PortfolioGuest[]
  // Set while a code is open.
  invitationExpiresAt?: string
  invitationLevel?: PortfolioAccessLevel
}

export interface PortfolioInvitation {
  // In this answer and nowhere else.
  code: string
  expiresAt?: string
}

export interface PortfolioInvitationPreview {
  portfolioName?: string
  ownerName?: string
  level?: PortfolioAccessLevel
  expiresAt?: string
  // To be shown before the code is taken.
  adminNotice?: string
}

// Outflows left out of spending because they went to an account of a person who
// opened a portfolio to the caller and to whom the caller opened one.
export interface TransfersToOthers {
  // Newest first, a hundred at most.
  latest?: { eventId?: string; accountId?: string; executedAt?: string; counterparty?: string; value?: string }[]
  events?: number
  value?: string
  // Of events, those with no value.
  unvaluedEvents?: number
}

// Spending that may not be: outflows after which something of about the same worth
// came to the owner on another chain. It is in the sums it stands beside. Absent
// when nobody looked, which is not the same as none.
export interface PossibleSwaps {
  events?: number
  value?: string
  // Of events, those with no value.
  unvaluedEvents?: number
}

export interface Holding {
  id: string
  // int64 serialized as string in JSON
  amount: string
  decimals?: number
  assetId: string
  accountId: string
  portfolioId?: string
  excluded?: boolean
  // Output-only provenance; stamped by the server on create.
  source?: ProvenanceSource
  importId?: string
  // Network this amount sits on ("eth", "base", "solana"). Empty means the
  // position is not chain-scoped (an exchange balance, a manual entry) — it
  // never means Ethereum. Sync writes one row per (account, asset, chain), so
  // the same token held on three chains is three holdings, not one sum.
  chain?: string
  // How soon this amount can be spent: "liquid", "staked", "unbonding",
  // "locked", "vesting". Empty means the source could not partition the
  // balance — it is NOT a synonym for liquid, and a runway figure must not
  // read it as one.
  liquidity?: string
  createdAt: string
  updatedAt: string
}

export interface Account {
  id: string
  userId: string
  name: string
  description?: string
  type: AccountType
  // Secret-looking keys (api_key, api_secret, *_token, ...) are write-only:
  // responses carry a "••••"+last4 mask. Echoing a masked value back keeps
  // the stored secret; a new value rotates it.
  data?: Record<string, string>
  portfolioId?: string
  capabilities?: AccountCapability[]
  // Admin-managed subset of capabilities shared system-wide.
  systemScopes?: AccountCapability[]
  // Stood down by its owner: keeps its key and holdings, but nothing syncs it
  // or takes it as a provider. Absent means active (proto3 omits false).
  disabled?: boolean
  disabledAt?: string
  createdAt: string
  updatedAt: string
}

// How much of its job an account or price source is doing. The state of a
// whole is decided by the server as the worst of its reasons; a client must not
// re-derive it. UNKNOWN means the instance cannot tell and is not OK.
export type HealthState =
  | 'HEALTH_STATE_UNSPECIFIED'
  | 'HEALTH_STATE_OK'
  | 'HEALTH_STATE_DEGRADED'
  | 'HEALTH_STATE_UNUSABLE'
  | 'HEALTH_STATE_UNKNOWN'
  // The owner's choice, not a fault.
  | 'HEALTH_STATE_DISABLED'

export interface HealthReason {
  kind: string
  // Written by the server and safe to show as is.
  message: string
  chain?: string
  failures?: number
  since?: string
  // When the account or source will be tried again.
  until?: string
  // Upstream error text; only ever present for admins.
  detail?: string
}

export interface AccountHealth {
  accountId: string
  accountName: string
  state: HealthState
  reasons?: HealthReason[]
}

// A price source the caller's prices depend on, named by provider only: a
// shared source is served by an account the caller may not own.
export interface SourceHealth {
  provider: string
  state: HealthState
  reasons?: HealthReason[]
}

export interface AccountHealthResponse {
  accounts?: AccountHealth[]
  sources?: SourceHealth[]
  sourcesState?: HealthState
}

// Prefix the backend uses when masking write-only secret values.
export const SECRET_MASK_PREFIX = '••••'

// What a provider does. A provider may do several: Binance both syncs an
// exchange account and quotes prices.
export type ProviderKind =
  | 'PROVIDER_KIND_UNSPECIFIED'
  | 'PROVIDER_KIND_PRICE'
  | 'PROVIDER_KIND_WALLET'
  | 'PROVIDER_KIND_EXCHANGE'

// An accounts.data entry a provider needs beyond the usual key and secret —
// a trust anchor, for instance, which no key field can hold.
export interface ProviderField {
  key: string
  title: string
  // What happens without it, in one sentence.
  help?: string
  required?: boolean
  // Wants a textarea rather than an input: a PEM block is not a line.
  multiline?: boolean
}

// A plan the provider meters a credential under, with the limits this instance
// applies by default. `name` is what goes into data["tier"]; empty is the
// provider's free keyed plan.
export interface ProviderTier {
  // Absent for the provider's free keyed plan: proto3 JSON omits an empty
  // string, so "" never reaches the wire as a value.
  name?: string
  rps?: number
  burst?: number
  // Requests the plan allows per period; absent when only rate is metered.
  quota?: number
  // "day", "month", or absent.
  quotaPeriod?: string
}

// Provider describes an external service an account can be created against.
// Served by PortfolioService.ListProviders — the same registry the resolver
// routes on, so the form offers what the backend actually uses rather than a
// list of its own that drifts.
export interface Provider {
  slug: string
  title?: string
  kinds?: ProviderKind[]
  // Capabilities an account must carry for this provider to be reachable.
  capabilities?: AccountCapability[]
  needsApiKey?: boolean
  needsApiSecret?: boolean
  // Answers with no account at all; an account naming the slug still wins,
  // which is how a free feed gets throttled or given a share of a shared plan.
  keyless?: boolean
  chains?: string[]
  fields?: ProviderField[]
  tiers?: ProviderTier[]
}

// Identity verdict (scam-filtering): whether an asset is what it claims to be.
// A permanent property, distinct from a real asset's situational risk and from a
// user's per-holding excluded decision.
export type IdentityVerdict =
  | 'unknown'
  | 'legit'
  | 'suspect'
  | 'scam'
  | 'impersonation'

// Asset identity is the composite (symbol, market, type): the same ticker may
// exist on different markets (AAPL on nasdaq vs an AAPL token on crypto).
export interface Asset {
  id: string
  name: string
  type: AssetType
  symbol?: string
  // Listing market/venue ("crypto" is the single global crypto market,
  // "nasdaq", "moex"), not the price source.
  market?: string
  // Quote currency/base where applicable.
  quote?: string
  tags: string[]
  // Scam-filtering identity verdict; "unknown" until scored.
  identityVerdict?: IdentityVerdict
  // Verdict provenance: "heuristic" | "provider:<name>" | "curated" | "user:<id>".
  verdictSource?: string
  // Last automated score in [0,1]. Absent for a user verdict and for an asset
  // that has never been scored — which is not the same as a score of zero.
  identityScore?: number
  // Which signals fired and what each weighed, so a verdict can be explained
  // rather than only announced. Empty until first scored.
  identitySignals?: Record<string, number>
  // When the current verdict was set.
  verdictSetAt?: string
  // Identities in external namespaces, and the situational risks on the asset.
  //
  // GetAsset populates both. ListAssets populates externalRefs only in the
  // namespaces the request names in refSources, and riskFlags never. Read an
  // empty array outside those as "not loaded", never as "this asset has none" —
  // proto3 cannot tell the two apart.
  externalRefs?: AssetExternalRef[]
  riskFlags?: AssetRiskFlag[]
  // The canonical asset this row is the same real thing as (a bridged or pegged
  // copy, a listing on another venue). Carried by every read; absent on a
  // canonical asset and on an unlinked one. The link groups rows and nothing
  // more: no price, verdict or holding crosses it.
  underlyingAssetId?: string
  // Both sides of the link, populated by GetAsset only. From any other read an
  // absent list means "not loaded", never "this asset has no members".
  // `underlying` can be absent beside a set underlyingAssetId: the backend
  // answers without it when its lookup failed.
  underlying?: LinkedAsset
  members?: LinkedAsset[]
  createdAt: string
  updatedAt: string
}

// LinkedAsset names the other side of an asset link, enough to label it.
export type LinkedAsset = Pick<Asset, 'id' | 'name' | 'type' | 'symbol' | 'market' | 'identityVerdict'>

// AssetExternalRef maps an asset to its identifier in an external namespace. On
// a chain, identity is the contract and not the symbol — this is what keeps a
// clone of a real ticker from merging into the real asset.
export interface AssetExternalRef {
  id: string
  assetId: string
  // Namespace: "onchain:<chain>", "coingecko", "cmc", broker ID spaces.
  source: string
  // Contract address, mint, coin id.
  ref: string
  // A manual link is terminal for auto-discovery.
  origin: 'auto' | 'manual' | 'seed'
  createdAt: string
}

// Risk-model axis 2: something true about a real asset's situation, as opposed
// to whether it is what it claims to be (that is the identity axis).
export type RiskFlagKind =
  | 'exploit'
  | 'depeg'
  | 'frozen_transfers'
  | 'deprecation'
  | 'delisting'
  | 'sanctions_freeze'

// Derived action direction (axis 3).
export type RiskActionHint = 'none' | 'hold' | 'exit_soon'

// AssetRiskFlag never changes a total: it does not exclude a holding and does
// not enter ValuationCoverage. It is disclosure, not arithmetic.
export interface AssetRiskFlag {
  id: string
  assetId: string
  kind: RiskFlagKind
  // Free-form context: what happened, where it was reported.
  note?: string
  actionHint?: RiskActionHint
  // When the flag must be revisited or ends. Required on write — a flag with no
  // review date never expires and turns the axis into a graveyard.
  reviewAt: string
  // Who set it: "user:<id>".
  setBy?: string
  createdAt: string
}

export type RuleStatus =
  | 'RULE_STATUS_UNKNOWN'
  | 'RULE_STATUS_ACTIVE'
  | 'RULE_STATUS_PAUSED'
  | 'RULE_STATUS_DISABLED'
  | 'RULE_STATUS_ERROR'

// AutomationService rule. `configuration` is a free-form JSON object
// (google.protobuf.Struct on the backend); for rule_type "target_allocation"
// it holds { targets: { [assetId]: percentage } }.
export interface Rule {
  id: string
  name: string
  description?: string
  ruleType: string
  portfolioId: string
  userId?: string
  status?: RuleStatus
  configuration?: Record<string, unknown>
  createdAt?: string
  updatedAt?: string
}

export interface StoredPrice {
  id: string
  sourceId: string
  assetId: string
  baseAssetId: string
  interval: string
  decimals?: number
  // int64 serialized as string in JSON
  last: string
  open?: string
  high?: string
  low?: string
  close?: string
  volume?: string
  // Market capitalisation observed with this quote, scaled by `decimals` like
  // the amounts above. Absent means the source reported none — which is not the
  // same statement as a capitalisation of zero. It travels with the price, not
  // with the asset: a quote is only as good as the market standing behind it.
  marketCap?: string
  timestamp: string
}

export interface PortfolioValueResponse {
  portfolioId: string
  quoteAssetId: string
  // int64 serialized as string in JSON
  totalValueAmount: string
  decimals?: number
  calculationTime: string
  // Quarantined holdings kept out of the total but disclosed so the number never
  // silently diverges from the wallet.
  excludedCount?: number
  excludedValueAmount?: string
  // Holdings the backend could not price at all. The total covers priced
  // holdings only (ADR-008), so this travels with it; the field was being
  // dropped on the floor here, which is how the dashboard came to invent its
  // own numbers for these rows.
  coverage?: ValuationCoverage
  // Of the reader's total only: the portfolios it is over. Their positions in no
  // portfolio are in it besides.
  portfolios?: { id: string; name?: string }[]
}

export interface ValuationCoverage {
  pricedCount?: number
  unpricedCount?: number
  unpriced?: UnpricedHolding[]
  unpricedTruncated?: boolean
  // The oldest fresh quote behind the result; unset when nothing was priced.
  pricesAsOf?: string
  // The oldest update among the SYNCED holdings behind the result. Unset with
  // pricedCount above zero means no synced amount stands behind it, not that
  // the amounts are current.
  amountsAsOf?: string
  // Priced holdings valued by a quote past the freshness policy. They stay in.
  staleCount?: number
}

export interface UnpricedHolding {
  holdingId?: string
  assetId?: string
  symbol?: string
  // UNPRICED_REASON_NO_QUOTE | UNPRICED_REASON_THIN_MARKET | UNPRICED_REASON_NEVER_PRICED
  //   | UNPRICED_REASON_NO_CROSS_RATE | UNPRICED_REASON_AMBIGUOUS_TICKER
  reason?: string
  // Since when the sources have been asked without answering. Set only with
  // NEVER_PRICED, where it turns "no price" into "no price for eleven days".
  askedSince?: string
  // The portfolio the position is in; absent for one in none, on a heatmap and
  // from a backend up to 0.38.
  portfolioId?: string
}

// What asking this asset's price sources has produced. Its caller is a
// disclosure that names a reason per position, so the shape is deliberately
// evidence — who was asked, since when — rather than a verdict.
//
// An asset nobody has ever asked about is ABSENT from the response, not
// zero-filled: an empty record would read as "asked, nothing came back", which
// is the opposite statement. The one exception is a contested ticker, present
// with `ambiguousTicker` set and possibly no attempt fields at all.
export interface AssetPricingStatus {
  assetId: string
  // True when some source has answered at some point. Such an asset has a price
  // row, so a valuation that still could not use it failed for another reason.
  everPriced?: boolean
  firstAskedAt?: string
  lastAskedAt?: string
  // Four sources silent for a week is a different statement from one source
  // silent for a week.
  sourcesAsked?: number
  // Another live asset on the same market claims this ticker and holds the
  // price, so no source is asked about this one. A fact about the catalogue,
  // not the attempt log.
  ambiguousTicker?: boolean
}

// --- Analytics (heatmap) ---

export type HeatmapGroupBy =
  | 'HEATMAP_GROUP_BY_UNSPECIFIED'
  | 'HEATMAP_GROUP_BY_ACCOUNT'
  | 'HEATMAP_GROUP_BY_PORTFOLIO'
export type HeatmapWindow = 'HEATMAP_WINDOW_24H' | 'HEATMAP_WINDOW_7D' | 'HEATMAP_WINDOW_30D'

// One treemap tile (leaf) or group (parent). Proto3 JSON omits zero values,
// so numeric fields may be absent.
export interface HeatmapNode {
  id: string
  label?: string
  parentId?: string
  size?: number
  colorValue?: number
  // On a leaf that groups linked rows, the canonical asset's own price.
  price?: number
  assetId?: string
  // The asset rows this leaf sums, the canonical one included when it is held.
  // On every leaf of the default map; empty with splitRows and on a group node.
  members?: HeatmapNodeMember[]
  // The size by how soon it can be spent. Absent on a backend up to 0.39.0.
  byLiquidity?: { liquidity?: string; size?: number }[]
}

export interface HeatmapNodeMember {
  assetId: string
  label?: string
  size?: number
}

export interface GetHeatmapResponse {
  nodes?: HeatmapNode[]
  quoteAssetId: string
  calculatedAt?: string
  // An unpriced holding draws no node, so this is the only place it shows up.
  coverage?: ValuationCoverage
  // Absent from responses that predate it (and from the demo data).
  breadth?: HeatmapBreadth
}

// Summary of the move behind a holding-backed heatmap, built from the same
// holdings, prices and window as the nodes. Counts are per holding and the
// denominator is the PRICED set: an unpriced holding has no move, so it is
// reported beside the ratio ("5 of 6 priced, 3 unpriced"), not under it.
// A holding priced from a stale quote is counted with its last quote's change
// and flagged, not dropped. Proto3 JSON omits zero counts, so any may be absent.
export interface HeatmapBreadth {
  // Priced holdings whose change over the window is above zero.
  upCount?: number
  // Holdings that drew a tile; equals coverage.pricedCount.
  pricedCount?: number
  // Holdings with no usable price; equals coverage.unpricedCount.
  unpricedCount?: number
  // Priced holdings with no price at or after the window start: inside
  // pricedCount, never in upCount, the weighted change or best/worst.
  noHistoryCount?: number
  // Holdings valued from a stale quote.
  staleCount?: number
  // Value-weighted change % over the window. Unset when no priced holding has
  // history; a present 0 is a real flat move.
  weightedChangePct?: number
  // Leaves with the highest and lowest change; unset under the same condition.
  best?: HeatmapBreadthLeaf
  worst?: HeatmapBreadthLeaf
}

export interface HeatmapBreadthLeaf {
  nodeId?: string // HeatmapNode.id of the leaf
  assetId?: string
  label?: string
  changePct?: number
  stale?: boolean // priced from a stale quote
}

// --- Analytics (runway) ---

// Whether a length in months could be stated, and if not, why.
export type RunwayStatus =
  | 'RUNWAY_STATUS_UNSPECIFIED'
  | 'RUNWAY_STATUS_KNOWN'
  | 'RUNWAY_STATUS_BURN_UNKNOWN'
  | 'RUNWAY_STATUS_INCOME_COVERS'
  | 'RUNWAY_STATUS_ZERO_BURN'
  | 'RUNWAY_STATUS_UNPRICED'
  | 'RUNWAY_STATUS_BEYOND_HORIZON'

export interface RunwayMonths {
  status?: RunwayStatus
  // Decimal months rounded down to a tenth ("14.3"). Set only with KNOWN.
  months?: string
}

export type BurnSource =
  | 'BURN_SOURCE_UNSPECIFIED'
  | 'BURN_SOURCE_OBSERVED'
  | 'BURN_SOURCE_UNKNOWN'

// One month of the observation window; `gaps` says why it is not covered.
export interface BurnMonth {
  month?: string
  covered?: boolean
  gaps?: string[]
}

// An account, or one chain of it, whose spending the observed burn misses.
export interface UnreadSpending {
  accountId?: string
  accountName?: string
  // Absent when it is the whole account.
  chain?: string
  reason?: string
}

// Outflows in one asset that no value includes.
export interface UnvaluedSpending {
  assetId?: string
  symbol?: string
  events?: number
}

// Values are raw integer strings scaled by valueDecimals.
export interface GetBurnResponse {
  valueDecimals?: number
  // Whether there is a figure, and that figure.
  source?: BurnSource
  monthlyValue?: string
  observedMonthlyValue?: string
  observedUnclassifiedValue?: string
  // Decimal fraction, 0.0000 to 1.0000.
  observedUnclassifiedShare?: string
  coveredMonths?: number
  observedUnknownReason?: string
  months?: BurnMonth[]
  unvalued?: UnvaluedSpending[]
  unread?: UnreadSpending[]
  warnings?: string[]
  observedParValue?: string
  observedParEvents?: number
  transfersToOthers?: TransfersToOthers
  // Of the six months read, and the part of the observed average resting on it.
  possibleSwaps?: PossibleSwaps
  observedPossibleSwapValue?: string
}

// How long the caller's liquid money lasts. Values are raw integer strings
// scaled by valueDecimals. Each of the three lengths has its own status.
export interface GetRunwayResponse {
  quoteAssetId?: string
  valueDecimals?: number
  calculatedAt?: string
  // liquid / (burn - income)
  months?: RunwayMonths
  // liquid / burn
  monthsWithoutIncome?: RunwayMonths
  // liquid stable / burn
  stableMonths?: RunwayMonths
  // The sum of liquid, locked and unflagged.
  totalValue?: string
  liquidValue?: string
  lockedValue?: string
  // Holdings whose source does not say how soon they can be spent.
  unflaggedValue?: string
  liquidStableValue?: string
  // Decimal fraction; absent when nothing is liquid.
  liquidStableShare?: string
  // incomeNetValue / 12, over [incomeFrom, incomeTo).
  monthlyIncomeValue?: string
  incomeNetValue?: string
  incomeFrom?: string
  incomeTo?: string
  // Events partly or wholly missing from the income, in either direction.
  unvaluedIncomeEvents?: number
  burn?: GetBurnResponse
  excludedCount?: number
  excludedValue?: string
  coverage?: ValuationCoverage
  notes?: string[]
  // Absent while no portfolio counted has a budget, and from a backend without budgets.
  withinBudgets?: RunwayWithinBudgets
}

// The runway if every portfolio with a budget keeps to it; the rest counts by
// what is observed.
export interface RunwayWithinBudgets {
  months?: RunwayMonths
  // What a month costs so; absent when there is nothing to work it out from.
  monthlyValue?: string
  // The part of monthlyValue that is observed and not budgeted.
  unbudgetedValue?: string
  // Why the figures may be off, or why there are none.
  notes?: string[]
}

// Proto3 JSON omits a zero, so a missing `decimals` is 0: shares, a token
// without a fraction. That is why the readers below default it.
//
// A raw amount may itself carry a fraction ("15.5" at 1 decimal is 1.55), which
// BigInt refuses. The same amount as a whole number at a wider scale.
function wholeRaw(raw: string, decimals = 0): { raw: string; scale: number } {
  const [whole, fraction = ''] = raw.split('.')
  return { raw: whole + fraction, scale: decimals + fraction.length }
}

// Converts a raw holding amount string to a decimal number, for display.
// e.g. holdingToDecimal("1140000", 8) → 0.0114
export function holdingToDecimal(amount: string | undefined | null, decimals = 0): number {
  if (!amount) return 0
  const { raw, scale } = wholeRaw(amount, decimals)
  return Number(BigInt(raw)) / Math.pow(10, scale)
}

// Converts decimal number to int64 holding amount string.
// e.g. decimalToHolding(0.0114, 8) → "1140000"
//
// Goes through the plain decimal text of the number rather than multiplying
// it: value * 10^decimals leaves float range for any 18-decimal token over
// ~1000 units and prints "1.2e+21", which is not an amount. Anything that
// starts from TEXT a person typed should use decimalStringToRaw directly and
// skip the float altogether.
export function decimalToHolding(value: number, decimals: number): string {
  return decimalStringToRaw(value.toFixed(Math.min(decimals, 100)), decimals)
}

// rawToDecimalString renders a raw amount exactly: "1234567890123456789012"
// at 18 decimals is "1234.567890123456789012", with no float in between and
// trailing zeros of the fraction dropped. For a field a person edits — what
// it shows is what an unedited save sends back.
export function rawToDecimalString(amount: string | undefined | null, decimals = 0): string {
  if (!amount) return '0'
  const { raw, scale } = wholeRaw(amount, decimals)
  const negative = raw.startsWith('-')
  const digits = (negative ? raw.slice(1) : raw).padStart(scale + 1, '0')
  const whole = digits.slice(0, digits.length - scale).replace(/^0+(?=\d)/, '')
  const fraction = scale > 0 ? digits.slice(digits.length - scale).replace(/0+$/, '') : ''
  return (negative ? '-' : '') + whole + (fraction ? '.' + fraction : '')
}

// sumQuantities adds holdings up in asset units, exactly. Rows of one group carry
// different scales (a bridged copy may have 18 decimals where the original has
// 8), so each raw amount is brought to the widest scale before adding.
export function sumQuantities(holdings: Pick<Holding, 'amount' | 'decimals'>[]): string {
  const parts = holdings.map(({ amount, decimals }) => {
    const { raw, scale } = wholeRaw(amount || '0', decimals)
    return { raw: BigInt(raw), scale }
  })
  const scale = Math.max(0, ...parts.map((p) => p.scale))
  const total = parts.reduce(
    (sum, p) => sum + p.raw * BigInt('1'.padEnd(scale - p.scale + 1, '0')),
    BigInt(0)
  )
  return rawToDecimalString(total.toString(), scale)
}

// decimalStringToRaw is the inverse of rawToDecimalString, exactly:
// "1234.567890123456789012" at 18 decimals is "1234567890123456789012". It refuses rather than rounds — more
// fraction digits than the asset carries, or anything that is not a plain
// non-negative decimal, is an error for the caller to show.
export function decimalStringToRaw(value: string, decimals: number): string {
  const text = value.trim()
  const m = /^(\d*)(?:\.(\d*))?$/.exec(text)
  if (!m || (m[1] === '' && (m[2] ?? '') === '')) {
    throw new Error(`"${value}" is not a non-negative decimal number`)
  }
  const fraction = (m[2] ?? '').replace(/0+$/, '')
  if (fraction.length > decimals) {
    throw new Error(`at most ${decimals} digits after the point for this asset`)
  }
  return BigInt((m[1] || '0') + fraction.padEnd(decimals, '0')).toString()
}

// MacroSeries is one policy-rate series from GetMacroRates. Nothing is valued
// from it; it is shown as read. value is a decimal string in percent, never a
// float. observationDate is the publisher's own date, readAt when this
// instance read it (the backend caches for hours).
export interface MacroSeries {
  series: string
  available?: boolean
  unavailableReason?: string
  value?: string
  observationDate?: string
  readAt?: string
  source?: string
  // The latest re-read failed: value is the last one read, at readAt.
  refreshFailed?: boolean
}

// --- Yields (GetYieldRates, GetYieldAlerts) ---
// Rates and sizes are decimal strings, dates YYYY-MM-DD. Proto3 JSON omits
// false, zero and empty values; an absent optional field means "not stated",
// never zero.

export type YieldKind =
  | 'YIELD_KIND_UNSPECIFIED'
  | 'YIELD_KIND_STABLECOIN'
  | 'YIELD_KIND_LIQUID_STAKING'
  | 'YIELD_KIND_US_TREASURY'
  | 'YIELD_KIND_MONEY_MARKET'
  | 'YIELD_KIND_OFZ'
  | 'YIELD_KIND_CORPORATE_BOND'

export type RiskFreeBasis =
  | 'RISK_FREE_BASIS_UNSPECIFIED'
  | 'RISK_FREE_BASIS_US_TREASURY_3M'
  | 'RISK_FREE_BASIS_OFZ_SAME_TERM'
  | 'RISK_FREE_BASIS_CBR_KEY_RATE'

export interface YieldPremium {
  basis?: RiskFreeBasis
  riskFreeRate?: string
  // Percentage points; below zero when the rate is under the risk-free one.
  points?: string
}

export interface DefiPool {
  chain?: string
  protocol?: string
  note?: string
  sizeUsd?: string
  baseRate?: string
  rewardRate?: string
  // More than half of the rate is rewards.
  mostlyRewards?: boolean
  // Far above the median of its kind: a sign of risk.
  unusuallyHigh?: boolean
  // The asset the pool takes, matched by contract. Absent when none was found.
  assetId?: string
}

export type YieldAssetKind =
  // Of the row itself, not of the asset it is linked to. Not known is not "earns nothing".
  | 'YIELD_ASSET_KIND_UNSPECIFIED'
  | 'YIELD_ASSET_KIND_PLAIN'
  | 'YIELD_ASSET_KIND_YIELD_BEARING'

export interface YieldAsset {
  assetId: string
  kind?: YieldAssetKind
  // Pools whose rate a holder already earns, largest first.
  poolIds?: string[]
}

export interface YieldBond {
  termDays?: number
  isin?: string
  // The day the yield is calculated to: the offer, else the maturity.
  yieldToDate?: string
  maturityDate?: string
  offerDate?: string
  // The broker's date for a bond that may end early; not the offer itself.
  callDate?: string
  amortizing?: boolean
  // false: checked and not above the limit. Absent: not checked.
  highPremium?: boolean
  // The exchange has not confirmed the terms, so there is no yieldToDate and no
  // premium. Older backends never send it.
  termsUnconfirmed?: boolean
}

export interface YieldRate {
  id: string
  kind?: YieldKind
  source?: string
  name?: string
  // Absent when earned in a coin, or when the source does not settle it.
  currency?: string
  rate?: string
  readAt?: string
  // The source answered and no longer lists it; the values are the last recorded.
  notFound?: boolean
  // The publisher's own day for the rate. Pools have none.
  observationDate?: string
  premium?: YieldPremium
  pool?: DefiPool
  bond?: YieldBond
}

export interface YieldGroup {
  kind?: YieldKind
  count?: number
  medianRate?: string
}

export interface YieldSource {
  source: string
  // False when it could not be read and nothing earlier is held.
  available?: boolean
  unavailableReason?: string
  readAt?: string
  // The last read failed: its rates are the last known, and some may be missing.
  refreshFailed?: boolean
}

export interface GetYieldRatesResponse {
  rates?: YieldRate[]
  groups?: YieldGroup[]
  sources?: YieldSource[]
  minSizeUsd?: string
  // Present, if empty, from a backend that matches pools to assets (after 0.39.0).
  assetMatches?: { assets?: YieldAsset[] }
}

export type YieldAlertKind =
  | 'YIELD_ALERT_KIND_UNSPECIFIED'
  | 'YIELD_ALERT_KIND_RATE_JUMP'
  | 'YIELD_ALERT_KIND_OUTFLOW'

export type YieldAlertState =
  | 'YIELD_ALERT_STATE_UNSPECIFIED'
  | 'YIELD_ALERT_STATE_ORDINARY'
  | 'YIELD_ALERT_STATE_OVER_LIMIT'
  | 'YIELD_ALERT_STATE_NOT_ENOUGH_DATA'

// What was compared to tell that money left. Older backends never send it.
export type OutflowMeasure =
  | 'OUTFLOW_MEASURE_UNSPECIFIED'
  // For a lending market the size is deposits less loans.
  | 'OUTFLOW_MEASURE_SIZE'
  | 'OUTFLOW_MEASURE_COINS'
  | 'OUTFLOW_MEASURE_DEPOSITS'

export type YieldAlertEnd =
  | 'YIELD_ALERT_END_UNSPECIFIED'
  | 'YIELD_ALERT_END_ORDINARY'
  | 'YIELD_ALERT_END_POOL_GONE'
  | 'YIELD_ALERT_END_RULE_OFF'
  | 'YIELD_ALERT_END_MEASURE_CHANGED'

export interface YieldAlertMeasure {
  rate?: { baseRate?: string; meanRate?: string; points?: string; meanFromPublisher?: boolean }
  // The changes are of what `measured` names, not of the pool's size.
  outflow?: { change1dPercent?: string; change7dPercent?: string; inCoins?: boolean; measured?: OutflowMeasure }
}

export interface YieldAlert {
  id: string
  kind?: YieldAlertKind
  poolId?: string
  poolKind?: YieldKind
  name?: string
  chain?: string
  protocol?: string
  note?: string
  startedOn?: string
  // Absent while the event lasts.
  endedOn?: string
  lastCheckedOn?: string
  raisedAt?: string
  // The figures of startedOn.
  measure?: YieldAlertMeasure
  // Set on an event that is over. Older backends never send it.
  endedBecause?: YieldAlertEnd
}

export interface YieldAlertCheck {
  poolId?: string
  kind?: YieldAlertKind
  state?: YieldAlertState
  reason?: string
  measure?: YieldAlertMeasure
}

export interface GetYieldAlertsResponse {
  alerts?: YieldAlert[]
  checks?: YieldAlertCheck[]
  // The newest recorded day. Absent when nothing is on record yet.
  checkedOn?: string
  // Neither today nor yesterday is on record.
  stale?: boolean
}

// --- Cash flow (GetIncomeReport, GetSpendingReport) ---
// Values are raw integer strings scaled by the response's valueDecimals, at the
// price of each event's own date.

export type IncomeKind =
  | 'INCOME_KIND_UNSPECIFIED'
  | 'INCOME_KIND_COUPON'
  | 'INCOME_KIND_DIVIDEND'
  | 'INCOME_KIND_INTEREST'
  | 'INCOME_KIND_STAKING_REWARD'
  | 'INCOME_KIND_OTHER'
  // A tax the source names no income for, and its corrections.
  | 'INCOME_KIND_TAX'

// One month x kind x paying asset x asset paid in. net = gross - tax. On a TAX
// row gross is zero, and tax is negative when refunds outweigh withholdings.
export interface IncomeReportRow {
  // First day of the month, UTC.
  month?: string
  incomeKind?: IncomeKind
  assetId?: string
  symbol?: string
  // Scaled by `decimals`, in the asset paid in.
  grossAmount?: string
  taxAmount?: string
  netAmount?: string
  decimals?: number
  // Of the events that had a price on their date.
  grossValue?: string
  taxValue?: string
  netValue?: string
  unvaluedEvents?: number
  payerAssetId?: string
  payerSymbol?: string
}

export interface GetIncomeReportResponse {
  quoteAssetId?: string
  valueDecimals?: number
  rows?: IncomeReportRow[]
  grossValue?: string
  taxValue?: string
  netValue?: string
  // Events in no value; one with two unpriced assets is listed twice.
  unvalued?: { eventId?: string; executedAt?: string; assetId?: string; symbol?: string }[]
  // Papers that paid and are not in the catalogue. Their income is in the sums,
  // on rows with no payer. ref is the paper's id at refSource.
  unresolvedPayers?: { refSource?: string; ref?: string; events?: number }[]
}

// One month x category.
export interface SpendingReportRow {
  month?: string
  // Outflows nobody has classified; the row names no category.
  unclassified?: boolean
  categoryId?: string
  categoryName?: string
  parentCategoryId?: string
  // One-off spends included.
  value?: string
  oneOffValue?: string
  events?: number
  unvaluedEvents?: number
}

export interface GetSpendingReportResponse {
  quoteAssetId?: string
  valueDecimals?: number
  // By month, then category; the unclassified row of a month comes last.
  rows?: SpendingReportRow[]
  value?: string
  unclassifiedValue?: string
  oneOffValue?: string
  // priceGap: the asset has prices, only none near these dates.
  unvalued?: (UnvaluedSpending & { priceGap?: boolean })[]
  warnings?: string[]
  parEvents?: number
  parValue?: string
  possibleSwaps?: PossibleSwaps
  transfersToOthers?: TransfersToOthers
  // Outflows of the period known to be in no value here; the undated among them may
  // be of any period.
  skippedMovements?: number
  undatedSkippedMovements?: number
  // Whose spending the report does not see, and why some of the period may be
  // missing though its accounts are read. Absent from older backends.
  unread?: UnreadSpending[]
  gaps?: string[]
}

// --- Possible swaps (ListSwapCandidates, ConfirmSwap) ---
// Values are raw integer strings scaled by the answer's valueDecimals.

// One ledger event of a swap.
export interface SwapSide {
  eventId: string
  accountId?: string
  accountName?: string
  chain?: string
  executedAt?: string
  counterparty?: string
  amounts?: { assetId?: string; symbol?: string; amount?: string; decimals?: number }[]
  // Absent when a movement has no price near the date.
  value?: string
}

export interface SwapArrival {
  arrival: SwapSide
  // int64, so a string in JSON.
  secondsAfter?: string
  // The likeliest one.
  suggested?: boolean
  // Value sent less value that came; negative when more came.
  lossValue?: string
}

export interface SwapCandidate {
  outflow: SwapSide
  // Soonest first.
  arrivals?: SwapArrival[]
  // Confirmed before, and the arrival is gone from the ledger. Not spending.
  arrivalLost?: boolean
}

export interface ListSwapCandidatesResponse {
  // Oldest first.
  candidates?: SwapCandidate[]
  // Absent when the search is switched off: an empty list then says nothing.
  searchEnabled?: boolean
  valueDecimals?: number
  warnings?: string[]
}

export interface ConfirmSwapResponse {
  dryRun?: boolean
  // The outflow with the named arrival alone.
  swap?: SwapCandidate
  // This arrival was confirmed for the outflow already.
  unchanged?: boolean
  valueDecimals?: number
  warnings?: string[]
}

// --- Classifying outflows (ListExpenseCategories, ClassifyOutflows) ---

// Two levels: a subcategory names its parent.
export interface ExpenseCategory {
  id: string
  name?: string
  parentId?: string
  // Shared by everybody, not the caller's own.
  system?: boolean
}

export type ExpenseKind =
  | 'EXPENSE_KIND_UNSPECIFIED'
  | 'EXPENSE_KIND_SPEND'
  | 'EXPENSE_KIND_OWN_TRANSFER'
  | 'EXPENSE_KIND_ONE_OFF'
  | 'EXPENSE_KIND_DUPLICATE'

export interface OutflowClassificationResult {
  eventId?: string
  // May differ from the one asked for: what went to an own address is an own transfer.
  kind?: ExpenseKind
  categoryId?: string
  // It was classified so already.
  unchanged?: boolean
  // The item was refused, though the call succeeded.
  error?: string
}

export interface ClassifyOutflowsResponse {
  items?: OutflowClassificationResult[]
  warnings?: string[]
}

// --- Upcoming payouts (GetUpcomingPayouts) ---
// A plan and not income. Dates are UTC days, "YYYY-MM-DD"; amounts are plain
// decimals. What the source does not state is absent, never zero.

export type PayoutKind = 'PAYOUT_KIND_UNSPECIFIED' | 'PAYOUT_KIND_DIVIDEND' | 'PAYOUT_KIND_COUPON'

export type PayoutStatus =
  | 'PAYOUT_STATUS_UNSPECIFIED'
  | 'PAYOUT_STATUS_DECLARED'
  | 'PAYOUT_STATUS_NOT_CONFIRMED'
  | 'PAYOUT_STATUS_CANCELLED'
  // A coupon of the bond's schedule.
  | 'PAYOUT_STATUS_SCHEDULED'

export type PayoutTax = 'PAYOUT_TAX_UNSPECIFIED' | 'PAYOUT_TAX_NOT_STATED' | 'PAYOUT_TAX_BEFORE' | 'PAYOUT_TAX_AFTER'

export type PayoutDateBasis =
  | 'PAYOUT_DATE_BASIS_UNSPECIFIED'
  | 'PAYOUT_DATE_BASIS_PAYMENT'
  // The payment date is not known.
  | 'PAYOUT_DATE_BASIS_RECORD'

export interface UpcomingPayout {
  // Described in the papers of the answer.
  assetId: string
  kind?: PayoutKind
  status?: PayoutStatus
  // The day the row stands at; dateBasis says which date it is.
  date: string
  dateBasis?: PayoutDateBasis
  paymentDate?: string
  recordDate?: string
  lastBuyDate?: string
  declaredDate?: string
  // Whether that day is before today; absent with the date.
  recordDatePassed?: boolean
  lastBuyDatePassed?: boolean
  amountPerPaper?: string
  // ISO code, absent with the amount.
  currency?: string
  tax?: PayoutTax
  // For the quantity held now. Absent also for a cancelled payout.
  amountIfHeld?: string
  sourceType?: string
}

// A day on which a bond may be ended early. No money is paid by it alone.
export interface BondOffer {
  assetId: string
  date: string
  // The source's own code, which it does not explain.
  sourceType?: string
}

// Why a paper has no schedule, or none newer than readAt.
export type PayoutGap =
  | 'PAYOUT_GAP_UNSPECIFIED'
  | 'PAYOUT_GAP_NOT_BOUND'
  | 'PAYOUT_GAP_NOT_READ_YET'
  | 'PAYOUT_GAP_UNREADABLE'
  | 'PAYOUT_GAP_UNKNOWN_PAPER'
  | 'PAYOUT_GAP_NO_ACCOUNT'

export interface PayoutPaper {
  assetId: string
  symbol?: string
  name?: string
  type?: AssetType
  quantity?: string
  // Absent when its schedule was never read: that it pays nothing is then not known.
  readAt?: string
  // Read more than 7 days ago.
  stale?: boolean
  gap?: PayoutGap
}

export interface GetUpcomingPayoutsResponse {
  // By date, then by symbol.
  payouts?: UpcomingPayout[]
  offers?: BondOffer[]
  // Every share, fund and bond held, whether it is to pay or not.
  papers?: PayoutPaper[]
  source?: string
  // The source is turned off in the settings of the instance.
  turnedOff?: boolean
  // Both inclusive.
  fromDate?: string
  toDate?: string
}
