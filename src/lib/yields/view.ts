/**
 * What the yields page and widget say about GetYieldRates and GetYieldAlerts,
 * apart from how it is drawn.
 *
 * This is observation, not advice: a high rate is a sign of risk. So nothing is
 * ordered by rate, rates of different currencies never share a list, and what
 * is not known is said in words instead of a zero or an empty cell.
 */

import type {
  GetYieldAlertsResponse,
  GetYieldRatesResponse,
  RiskFreeBasis,
  YieldAlert,
  YieldAlertCheck,
  YieldAlertEnd,
  YieldAlertKind,
  YieldAlertMeasure,
  YieldGroup,
  YieldKind,
  YieldRate,
  YieldSource,
} from '@/lib/api/backend-types'

// --- Kinds and sources ---

interface KindInfo {
  label: string
  /** Where the kind is shown when it has no rates to take a currency from. */
  home: string
  sources: string[]
  pool?: boolean
}

export const IN_COIN = 'coin'
export const UNSTATED = 'unstated'

/** In display order. */
const KINDS: Partial<Record<YieldKind, KindInfo>> = {
  YIELD_KIND_STABLECOIN: { label: 'DeFi stablecoin pools', home: 'USD', sources: ['defillama'], pool: true },
  YIELD_KIND_LIQUID_STAKING: { label: 'Liquid staking', home: IN_COIN, sources: ['defillama'], pool: true },
  YIELD_KIND_US_TREASURY: { label: 'US Treasuries', home: 'USD', sources: ['fred'] },
  YIELD_KIND_MONEY_MARKET: { label: 'Russian money market', home: 'RUB', sources: ['cbr'] },
  YIELD_KIND_OFZ: { label: 'OFZ', home: 'RUB', sources: ['tinvest', 'moex'] },
  YIELD_KIND_CORPORATE_BOND: { label: 'Russian corporate bonds', home: 'RUB', sources: ['tinvest'] },
}
export const YIELD_KINDS = Object.keys(KINDS) as YieldKind[]

const kindOf = (r: YieldRate): YieldKind => r.kind ?? 'YIELD_KIND_UNSPECIFIED'
export const kindLabel = (kind: YieldKind) => KINDS[kind]?.label ?? 'Other instruments'
export const isPoolKind = (kind: YieldKind) => KINDS[kind]?.pool ?? false

const SOURCE_LABELS: Record<string, string> = {
  defillama: 'DefiLlama',
  fred: 'FRED',
  cbr: 'Bank of Russia',
  tinvest: 'T-Invest',
  moex: 'Moscow Exchange',
}
export const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? source

// --- Merging the partial answers ---

export interface YieldsPart {
  kinds: YieldKind[]
  data?: GetYieldRatesResponse
  pending?: boolean
  error?: string
  /** Its source was still being read at the last answer, and it is not asked for again by itself. */
  givenUp?: boolean
}

export interface SourceState extends YieldSource {
  /** Still not read, and no part asks for it any more. */
  givenUp?: boolean
}

export interface YieldsData {
  rates: YieldRate[]
  groups: YieldGroup[]
  sources: SourceState[]
  /** Asks anew for what was given up; absent when nothing was. */
  askAgain?: () => void
  /** That request is under way. */
  asking?: boolean
  /** The size limit the backend applied to pools. */
  minSizeUsd?: string
  /** Absent when the pools were not answered for, or by a backend that does not match them. */
  assetMatches?: GetYieldRatesResponse['assetMatches']
  /** Kinds not answered for yet. */
  pending: YieldKind[]
  /** Kinds with no current answer, with the reason. They may still have earlier rates. */
  failed: Partial<Record<YieldKind, string>>
}

export function mergeYields(parts: YieldsPart[]): YieldsData {
  const sources = new Map<string, SourceState>()
  const answered = parts.flatMap((p) =>
    (p.data?.sources ?? []).map((s): SourceState => (p.givenUp && isStillRead(s) ? { ...s, givenUp: true } : s))
  )
  for (const s of answered) {
    const seen = sources.get(s.source)
    const unreadKinds = [...new Set([...(seen?.unreadKinds ?? []), ...(s.unreadKinds ?? [])])]
    // One publisher can stand behind several parts; it is unavailable only when
    // no part got anything from it.
    sources.set(
      s.source,
      seen
        ? {
            ...(seen.available ? seen : s),
            refreshFailed: Boolean(seen.refreshFailed || s.refreshFailed),
            ...(unreadKinds.length > 0 && { unreadKinds }),
            // While one part still asks, more may come.
            givenUp: ([seen, s].some((p) => p.givenUp) && ![seen, s].some(isAwaited)) || undefined,
          }
        : s
    )
  }
  // An older backend drops a kind it does not know from the request, and with no
  // kind left it answers with all it has. Only what was asked for is taken, or
  // the pools would be listed once per request.
  const asked = (p: YieldsPart) => (r: { kind?: YieldKind }) => !r.kind || p.kinds.includes(r.kind)
  return {
    rates: parts.flatMap((p) => (p.data?.rates ?? []).filter(asked(p))),
    groups: parts.flatMap((p) => (p.data?.groups ?? []).filter(asked(p))),
    sources: [...sources.values()],
    minSizeUsd: parts.find((p) => p.kinds.some(isPoolKind))?.data?.minSizeUsd,
    assetMatches: parts.find((p) => p.kinds.some(isPoolKind))?.data?.assetMatches,
    pending: parts.flatMap((p) => (p.pending ? p.kinds : [])),
    failed: Object.fromEntries(
      parts.flatMap((p) =>
        p.error ? p.kinds.map((k) => [k, p.error]) : unreported(p).map((k) => [k, NOT_REPORTED])
      )
    ),
  }
}

/** What a page says of something the backend is too old to have. */
export const NOT_REPORTED = 'not supported by this backend version'

// An answer names the publishers it needed, those it could not read included.
// One that names none of a kind's publishers was not made for that kind.
function unreported({ kinds, data }: YieldsPart): YieldKind[] {
  if (!data) return []
  const read = (data.sources ?? []).map((s) => s.source)
  return kinds.filter((k) => !KINDS[k]?.sources.some((s) => read.includes(s)))
}

// --- Numbers and dates ---

// Two decimals, except that a small non-zero value is never printed as zero.
function fixed(value: string): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  if (n !== 0 && Math.abs(n) < 0.005) return String(Number(n.toPrecision(1)))
  return n.toFixed(2)
}

export const percent = (value: string) => `${fixed(value)}%`

function signed(value: string): string {
  return Number(value) > 0 ? `+${fixed(value)}` : fixed(value)
}

export function usd(value: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(Number(value))
}

/** The publisher's day when it states one, else the day this instance read it. */
export function valueDate(r: YieldRate): string {
  if (r.observationDate) return `as of ${r.observationDate}`
  if (r.readAt) return `read ${r.readAt.slice(0, 10)}`
  return 'date not known'
}

/** Why a value is not current, or undefined when nothing says so. */
export function staleMark(r: YieldRate, sources: YieldSource[]): { label: string; title: string } | undefined {
  if (r.notFound) {
    return {
      label: 'no longer listed',
      title: 'The source no longer lists it; these are the last recorded values. It does not say where the money went.',
    }
  }
  if (sources.some((s) => s.source === r.source && s.refreshFailed)) {
    return { label: 'last known', title: `${sourceLabel(r.source ?? '')} did not answer the latest request.` }
  }
}

// --- Order and sections ---

// Days on one scale within a kind: bonds carry dates, Treasuries a term.
function endOf(r: YieldRate): number {
  const date = r.bond?.yieldToDate ?? r.bond?.maturityDate
  return date ? Date.parse(date) / 86_400_000 : (r.bond?.termDays ?? Infinity)
}

function sizeOf(r: YieldRate): number {
  return Number(r.pool?.sizeUsd ?? -1)
}

/** Pools largest first; what has no size, by the day its yield runs to. Never by rate. */
export function sortRates(rates: YieldRate[]): YieldRate[] {
  return [...rates].sort((a, b) => {
    const bySize = sizeOf(b) - sizeOf(a)
    if (bySize !== 0) return bySize
    const [endA, endB] = [endOf(a), endOf(b)]
    return endA === endB ? a.id.localeCompare(b.id) : endA - endB
  })
}

export interface YieldBlock {
  kind: YieldKind
  rates: YieldRate[]
}

export interface YieldSection {
  /** ISO code, IN_COIN or UNSTATED. */
  currency: string
  blocks: YieldBlock[]
}

export function sectionTitle(currency: string): string {
  if (currency === IN_COIN) return 'Paid in the staked coin'
  if (currency === UNSTATED) return 'Currency not stated'
  return currency
}

const currencyOf = (r: YieldRate) =>
  r.currency ?? (kindOf(r) === 'YIELD_KIND_LIQUID_STAKING' ? IN_COIN : UNSTATED)

const SECTION_ORDER = ['RUB', 'USD']
const sectionRank = (currency: string) => {
  if (currency === IN_COIN) return 98
  if (currency === UNSTATED) return 99
  const i = SECTION_ORDER.indexOf(currency)
  return i < 0 ? 97 : i
}

/**
 * One section per currency, one block per kind inside it. A kind named in
 * `empty` keeps a block with no rates in its home section, to say why.
 */
export function sections(rates: YieldRate[], empty: YieldKind[]): YieldSection[] {
  const present = new Set([...rates.map(kindOf), ...empty])
  const order = [...YIELD_KINDS.filter((k) => present.has(k)), ...[...present].filter((k) => !KINDS[k])]
  const byCurrency = new Map<string, YieldBlock[]>()
  const add = (currency: string, block: YieldBlock) =>
    byCurrency.set(currency, [...(byCurrency.get(currency) ?? []), block])

  for (const kind of order) {
    const own = sortRates(rates.filter((r) => kindOf(r) === kind))
    if (own.length === 0) add(KINDS[kind]?.home ?? UNSTATED, { kind, rates: [] })
    for (const currency of new Set(own.map(currencyOf))) {
      add(currency, { kind, rates: own.filter((r) => currencyOf(r) === currency) })
    }
  }
  return [...byCurrency]
    .map(([currency, blocks]) => ({ currency, blocks }))
    .sort((a, b) => sectionRank(a.currency) - sectionRank(b.currency) || a.currency.localeCompare(b.currency))
}

/** Why a kind has no rates. */
export function emptyKindReason(kind: YieldKind, data: YieldsData): string {
  if (data.pending.includes(kind)) return 'Loading…'
  const failed = data.failed[kind]
  if (failed) return `Unavailable: ${failed}`
  const own = data.sources.filter((s) => KINDS[kind]?.sources.includes(s.source))
  const partly = own.filter((s) => s.unreadKinds?.includes(kind))
  const reading = own.filter((s) => isStillRead(s) && (!s.available || partly.includes(s)))
  if (reading.length > 0) {
    const awaited = reading.filter(isAwaited)
    const names = (awaited.length > 0 ? awaited : reading).map((s) => sourceLabel(s.source)).join(', ')
    return awaited.length > 0 ? `Still being read: ${names}` : `Did not answer in time: ${names}`
  }
  const down = own.filter((s) => !s.available)
  if (down.length > 0) return `Unavailable: ${down.map(sourceProblem).join('; ')}`
  if (partly.length > 0) return partly.map(partNote).join(' ')
  if (isPoolKind(kind) && data.minSizeUsd) return `No pools of ${usd(data.minSizeUsd)} or more are listed`
  return 'None listed'
}

/** The server goes on reading it, so a later answer has more. Never so of the pools: their next read is minutes away. */
export const isStillRead = (s: YieldSource) => s.source !== 'defillama' && Boolean(s.unreadKinds?.length)

/** Still being read, and the page will ask for it again. */
const isAwaited = (s: SourceState) => isStillRead(s) && !s.givenUp

export function sourceProblem(s: SourceState): string {
  const reading = s.givenUp ? 'did not answer in time' : 'still being read'
  return `${sourceLabel(s.source)}: ${isStillRead(s) ? reading : (s.unavailableReason ?? 'no reason given')}`
}

/** What of a source is not read in full, or undefined when nothing says so. */
export function partNote(s: SourceState): string | undefined {
  if (!s.unreadKinds?.length) return undefined
  const [name, kinds] = [sourceLabel(s.source), s.unreadKinds.map(kindLabel).join(', ')]
  if (s.givenUp) {
    return s.available
      ? `${name} did not answer in full in time. Not complete: ${kinds}.`
      : `${name} did not answer in time: nothing of it is shown.`
  }
  if (isStillRead(s)) {
    return s.available
      ? `${name} is still being read. Not complete yet: ${kinds}.`
      : `${name} is still being read: nothing of it is shown yet.`
  }
  return s.available
    ? `${name} was not read in full. ${kinds}: only pools recorded here in the last seven days are listed.`
    : undefined
}

/** A source that did not answer the latest request, while its earlier answer is shown. */
export const silentSource = (s: YieldSource) =>
  `${sourceLabel(s.source)} did not answer: its last known values are shown${
    s.readAt ? `, read ${s.readAt.slice(0, 10)}` : ''
  }, and some may be missing.`

// --- Premium ---

const BASIS_LABELS: Partial<Record<RiskFreeBasis, string>> = {
  RISK_FREE_BASIS_US_TREASURY_3M: '3-month US Treasury',
  RISK_FREE_BASIS_OFZ_SAME_TERM: 'OFZ of the same term',
  RISK_FREE_BASIS_CBR_KEY_RATE: 'Bank of Russia key rate',
}

export interface PremiumText {
  points?: string
  /** What it is measured from, or why there is none. */
  detail: string
}

export function premiumText(r: YieldRate, data: Pick<YieldsData, 'rates' | 'sources'>): PremiumText {
  const p = r.premium
  if (p?.points !== undefined) {
    const over = BASIS_LABELS[p.basis ?? 'RISK_FREE_BASIS_UNSPECIFIED'] ?? 'risk-free rate'
    return {
      points: `${signed(p.points)} pts`,
      detail: `over ${over}${p.riskFreeRate === undefined ? '' : ` (${percent(p.riskFreeRate)})`}`,
    }
  }
  return { detail: noPremiumReason(r, data) }
}

/**
 * The contract gives no reason in words, so it is derived from the fields that
 * imply one. When none does, that is what is said: a cause must not be guessed.
 */
function noPremiumReason(r: YieldRate, { rates, sources }: Pick<YieldsData, 'rates' | 'sources'>): string {
  if (r.rate === undefined) return 'the source states no rate'
  if (r.currency === undefined) {
    return currencyOf(r) === IN_COIN
      ? 'paid in a coin, which has no risk-free rate'
      : 'the source does not state the currency'
  }
  if (r.currency !== 'USD' && r.currency !== 'RUB') return `no risk-free rate for ${r.currency}`
  if (r.bond?.amortizing) return 'repaid in parts, so no single term to compare'
  if (r.bond?.termsUnconfirmed) return "the exchange has not confirmed the bond's terms"
  if (r.bond && r.bond.termDays === undefined) return 'the day the yield runs to is not confirmed'

  let needed = ['fred']
  if (r.currency === 'RUB') {
    const curveRead = rates.some((o) => o.kind === 'YIELD_KIND_OFZ' && o.rate !== undefined)
    needed = r.kind === 'YIELD_KIND_MONEY_MARKET' || curveRead ? ['cbr'] : ['tinvest', 'moex']
  }
  const down = sources.filter((s) => needed.includes(s.source) && !s.available)
  if (down.length > 0) return `risk-free rate not read. ${down.map(sourceProblem).join('; ')}`
  const reading = sources.filter((s) => needed.includes(s.source) && isStillRead(s))
  if (reading.length > 0) return `not given. ${reading.map(sourceProblem).join('; ')}`
  return 'not given, and the answer does not say why'
}

// --- Bond dates ---

/**
 * What the yield runs to. A corporate bond's date is confirmed only by the
 * exchange: without a current answer from it the date is the maturity assumed.
 */
export function bondDates(r: YieldRate, sources: YieldSource[]): string[] {
  if (r.kind === 'YIELD_KIND_MONEY_MARKET') return ['overnight']
  const b = r.bond
  if (!b) return []
  if (r.kind === 'YIELD_KIND_US_TREASURY') return b.termDays === undefined ? [] : ['constant maturity']

  const exchange = sources.find((s) => s.source === 'moex')
  const confirmed =
    !b.termsUnconfirmed &&
    (r.kind !== 'YIELD_KIND_CORPORATE_BOND' || Boolean(exchange?.available && !exchange.refreshFailed))
  const mark = confirmed ? '' : ' (not confirmed by the exchange)'

  const out: string[] = []
  if (b.offerDate) out.push(`yield to the offer on ${b.offerDate}${mark}`)
  else if (b.yieldToDate) out.push(`yield to ${b.yieldToDate}${mark}`)
  else out.push('the day the yield runs to is not confirmed')
  if (b.maturityDate && b.maturityDate !== b.yieldToDate) out.push(`matures ${b.maturityDate}`)
  if (b.callDate && !b.offerDate) out.push(`may end early around ${b.callDate}, not confirmed`)
  return out
}

// --- Marks ---

export interface Mark {
  label: string
  title: string
}

export function marks(r: YieldRate, groups: YieldGroup[]): Mark[] {
  const out: Mark[] = []
  if (r.pool?.mostlyRewards) {
    out.push({ label: 'mostly rewards', title: 'More than half of the rate is paid in reward tokens, which can stop.' })
  }
  if (r.pool?.unusuallyHigh) {
    const median = groups.find((g) => g.kind === r.kind)?.medianRate
    out.push({
      label: 'unusually high',
      title: `Far above its group${median === undefined ? '' : ` (median ${percent(median)})`}: a sign of risk.`,
    })
  }
  if (r.bond?.highPremium) {
    out.push({ label: 'high premium', title: 'Far above the OFZ of the same term: a sign of risk.' })
  }
  return out
}

/** A rouble corporate bond the high-premium check did not cover. */
export const premiumUnchecked = (r: YieldRate) =>
  r.kind === 'YIELD_KIND_CORPORATE_BOND' && r.currency === 'RUB' && r.bond?.highPremium === undefined

// --- Alerts ---

export const openAlerts = (data?: GetYieldAlertsResponse) => (data?.alerts ?? []).filter((a) => !a.endedOn)
export const endedAlerts = (data?: GetYieldAlertsResponse) => (data?.alerts ?? []).filter((a) => a.endedOn)

const END_REASONS: Partial<Record<YieldAlertEnd, string>> = {
  YIELD_ALERT_END_ORDINARY: 'back within the limits',
  YIELD_ALERT_END_POOL_GONE: 'the pool has been off the record for more than seven days',
  YIELD_ALERT_END_RULE_OFF: 'the rule that raised it was turned off in the settings',
  YIELD_ALERT_END_MEASURE_CHANGED:
    'the pool is now measured by something else, so the event can be neither confirmed nor refuted',
}

/** Why an event is over. An older backend gives no reason, which is not "back to ordinary". */
export const endReason = (a: YieldAlert) =>
  `Ended: ${END_REASONS[a.endedBecause ?? 'YIELD_ALERT_END_UNSPECIFIED'] ?? 'the reason is not given'}.`

interface OutflowWords {
  /** The event, before its date. */
  fell: string
  /** The check of it. */
  label: string
  /** What the percentages are of. */
  counted?: string
  /** The figure cannot tell new loans from withdrawals. */
  loansToo?: boolean
}

function outflowWords(outflow: YieldAlertMeasure['outflow']): OutflowWords {
  switch (outflow?.measured) {
    case 'OUTFLOW_MEASURE_DEPOSITS':
      return { fell: 'Deposits fell', label: 'Deposits', counted: 'deposits' }
    case 'OUTFLOW_MEASURE_COINS':
      return { fell: 'Staked coins fell', label: 'Staked coins', counted: 'staked coins' }
    default:
      // The size of a lending market is deposits less loans. An older backend
      // names no measure and says only whether it counted coins.
      return {
        fell: 'Available size fell',
        label: 'Size',
        counted: outflow?.inCoins ? 'staked coins' : undefined,
        loansToo: !outflow?.inCoins,
      }
  }
}

const change = (value: string | undefined, period: string) =>
  value === undefined ? `${period} not measured` : `${signed(value)}% ${period}`

/** When it began and what was measured that day. */
export function alertText(a: YieldAlert, checkedOn?: string): { title: string; detail: string } {
  const started = a.startedOn ?? 'an unknown day'
  const when = a.endedOn ? `from ${started} to ${a.endedOn}` : `since ${started}`
  const old =
    !a.endedOn && a.lastCheckedOn && checkedOn && a.lastCheckedOn < checkedOn
      ? ` Last measured on ${a.lastCheckedOn}.`
      : ''
  const { rate, outflow } = a.measure ?? {}

  if (a.kind === 'YIELD_ALERT_KIND_RATE_JUMP') {
    const figures = rate
      ? `Base rate ${rate.baseRate === undefined ? 'not stated' : percent(rate.baseRate)} against a 30-day mean of ${
          rate.meanRate === undefined ? 'not stated' : percent(rate.meanRate)
        }${rate.points === undefined ? '' : ` (${signed(rate.points)} pts)`}${
          rate.meanFromPublisher ? ", the mean being the publisher's own" : ''
        }.`
      : 'No figures given.'
    const points = Number(rate?.points ?? 0)
    const event = points > 0 ? 'Rate jump' : points < 0 ? 'Rate drop' : 'Rate change'
    return { title: `${event} ${when}`, detail: figures + old }
  }
  if (a.kind === 'YIELD_ALERT_KIND_OUTFLOW') {
    const { fell, counted, loansToo } = outflowWords(outflow)
    const figures = outflow
      ? `${change(outflow.change1dPercent, 'in a day')}, ${change(outflow.change7dPercent, 'in 7 days')}${
          counted ? `, counted in ${counted}` : ''
        }.`
      : 'No figures given.'
    const caveat = loansToo ? ' In a lending market this can be new loans as well as withdrawals.' : ''
    return { title: `${fell} ${when}`, detail: figures + caveat + old }
  }
  return { title: `Event of an unknown kind ${when}`, detail: `No figures this page can read.${old}` }
}

const CHECKS: { kind: YieldAlertKind; label: (c?: YieldAlertCheck) => string }[] = [
  { kind: 'YIELD_ALERT_KIND_RATE_JUMP', label: () => 'Rate' },
  { kind: 'YIELD_ALERT_KIND_OUTFLOW', label: (c) => outflowWords(c?.measure?.outflow).label },
]

/** What the last check said of one pool where no open alert covers it. */
export function poolCheckLines(poolId: string, data: GetYieldAlertsResponse): string[] {
  if (!data.checkedOn) return ['not enough data yet']
  const own = (data.checks ?? []).filter((c) => c.poolId === poolId)
  if (own.length === 0) return ['not checked']
  const open = openAlerts(data).filter((a) => a.poolId === poolId)

  const lines: string[] = []
  let calm = 0
  for (const { kind, label } of CHECKS) {
    if (open.some((a) => a.kind === kind)) continue
    const check = own.find((c) => c.kind === kind)
    const state = checkState(check)
    if (state === 'calm') calm++
    else lines.push(`${label(check)}: ${state}`)
  }
  // Only what was measured on both counts may read as calm.
  if (calm === CHECKS.length) return [`no events on ${data.checkedOn}`]
  return lines
}

function checkState(c?: YieldAlertCheck): string {
  switch (c?.state) {
    case 'YIELD_ALERT_STATE_ORDINARY':
      return 'calm'
    case 'YIELD_ALERT_STATE_OVER_LIMIT':
      return 'over the limit'
    case 'YIELD_ALERT_STATE_NOT_ENOUGH_DATA':
      return `not enough data yet${c.reason ? ` (${c.reason})` : ''}`
    default:
      return 'not known'
  }
}

/** One line on the state of the alerts as a whole. */
export function alertSummary(data: GetYieldAlertsResponse): string {
  if (!data.checkedOn) return 'Not enough data yet: no day is on record, so nothing has been checked.'

  const checks = data.checks ?? []
  const pools = new Set(checks.map((c) => c.poolId))
  // A pool counts as measured only when both checks say so; a missing one does not.
  const measured = (poolId: string | undefined, kind: YieldAlertKind) =>
    checks.some(
      (c) =>
        c.poolId === poolId &&
        c.kind === kind &&
        (c.state === 'YIELD_ALERT_STATE_ORDINARY' || c.state === 'YIELD_ALERT_STATE_OVER_LIMIT')
    )
  const unmeasured = [...pools].filter((id) => !CHECKS.every(({ kind }) => measured(id, kind)))
  const open = openAlerts(data).length
  const over = checks.some((c) => c.state === 'YIELD_ALERT_STATE_OVER_LIMIT')
  const parts: string[] = []
  if (open > 0) parts.push(`${open} open ${open === 1 ? 'event' : 'events'}.`)
  else if (over) parts.push('Some pools are over a limit.')
  if (pools.size === 0) parts.push(`No pool was checked on ${data.checkedOn}.`)
  else if (unmeasured.length === pools.size) parts.push('Not enough data yet to check every pool in full.')
  else if (unmeasured.length > 0) parts.push(`Not enough data yet for ${unmeasured.length} of ${pools.size} pools.`)
  else if (open === 0 && !over) parts.push(`No events in ${pools.size} ${pools.size === 1 ? 'pool' : 'pools'}.`)
  parts.push(
    data.stale
      ? `Last checked on ${data.checkedOn}: the source has not answered since.`
      : `Checked on ${data.checkedOn}.`
  )
  return parts.join(' ')
}
