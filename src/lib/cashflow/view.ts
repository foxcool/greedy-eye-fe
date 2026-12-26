/**
 * What the cash flow page says about GetIncomeReport and GetSpendingReport,
 * apart from how it is drawn. Sums are added as integers, never as floats, and
 * what a sum leaves out is said in words beside it.
 */

import {
  rawToDecimalString,
  sumQuantities,
  type Account,
  type AccountHealthResponse,
  type GetBurnResponse,
  type GetIncomeReportResponse,
  type GetSpendingReportResponse,
  type IncomeKind,
  type IncomeReportRow,
  type Portfolio,
  type SpendingReportRow,
  type TransfersToOthers,
} from '@/lib/api/backend-types'
import { inRunway } from '@/lib/portfolios/access'
import { formatCurrency } from '@/lib/mocks'

// --- Whose income ---

export type IncomeScope = { portfolioId: string } | { accountId: string }

/**
 * To a backend up to 0.38 a report covers one portfolio or one account, so "all"
 * is every portfolio the reader counts in their runway, which the server says of
 * each, and every account of theirs outside any. Its runway sums the income the
 * same way, and the two figures have to agree. A service account is a provider key
 * and earns nothing.
 */
export function incomeScopes(portfolioId: string | undefined, portfolios: Portfolio[], accounts: Account[]): IncomeScope[] {
  if (portfolioId) return [{ portfolioId }]
  return [
    ...portfolios.filter(inRunway).map((p) => ({ portfolioId: p.id })),
    ...accounts
      .filter((a) => !a.portfolioId && a.type !== 'ACCOUNT_TYPE_SERVICE')
      .map((a) => ({ accountId: a.id })),
  ]
}

// --- Income ---

export interface Money {
  /** Decimal strings in the display currency. */
  gross: string
  tax: string
  net: string
  /** Events with no price on their date, in none of the three. */
  unvalued: number
  /** Nothing here had a price: the zeros are not amounts. */
  unknown: boolean
}

export interface IncomeRow extends Money {
  key: string
  label: string
  /** A tax the source ties to no payment: it has no gross. */
  untiedTax: boolean
  /** Net in the asset it was paid in; absent when that is the display currency. */
  paid?: string
}

export interface IncomeMonth extends Money {
  month: string
  rows: IncomeRow[]
}

export interface Income extends Money {
  months: IncomeMonth[]
  /** One line per event left out of the sums. */
  unvaluedEvents: string[]
  /** One line per paper that paid and is not in the catalogue; its income is in the sums. */
  unresolvedPayers: string[]
}

/** In display order; the tax tied to no payment closes the month. */
const KINDS: [IncomeKind, string][] = [
  ['INCOME_KIND_COUPON', 'Coupon'],
  ['INCOME_KIND_DIVIDEND', 'Dividend'],
  ['INCOME_KIND_INTEREST', 'Interest'],
  ['INCOME_KIND_STAKING_REWARD', 'Staking reward'],
  ['INCOME_KIND_OTHER', 'Other income'],
  ['INCOME_KIND_UNSPECIFIED', 'Income of an unknown kind'],
  ['INCOME_KIND_TAX', 'Tax not tied to a payment'],
]
const rank = (kind: IncomeKind) => {
  const i = KINDS.findIndex(([k]) => k === kind)
  return i < 0 ? KINDS.length - 2 : i
}

type Scaled = IncomeReportRow & { valueDecimals: number }

const isZero = (decimal: string) => !/[1-9]/.test(decimal)

function add(rows: Scaled[]): Money {
  const sum = (field: 'grossValue' | 'taxValue' | 'netValue') =>
    sumQuantities(rows.map((r) => ({ amount: r[field] ?? '0', decimals: r.valueDecimals })))
  const [gross, tax, net] = [sum('grossValue'), sum('taxValue'), sum('netValue')]
  const unvalued = rows.reduce((n, r) => n + (r.unvaluedEvents ?? 0), 0)
  return { gross, tax, net, unvalued, unknown: unvalued > 0 && [gross, tax, net].every(isZero) }
}

/** The reports of every scope as one, newest month first. */
export function income(reports: GetIncomeReportResponse[]): Income {
  const all: Scaled[] = reports.flatMap((r) =>
    (r.rows ?? []).map((row) => ({ ...row, valueDecimals: r.valueDecimals ?? 0 }))
  )
  const quotes = new Set(reports.map((r) => r.quoteAssetId))
  const months = groupBy(all, (r) => r.month ?? '')
    .map(([month, rows]): IncomeMonth => ({
      ...add(rows),
      month,
      rows: groupBy(rows, (r) => [r.incomeKind, r.payerAssetId, r.assetId].join('|'))
        .sort(([, [a]], [, [b]]) => rank(kindOf(a)) - rank(kindOf(b)) || nameOf(a).localeCompare(nameOf(b)))
        .map(([key, same]) => incomeRow(key, same, quotes)),
    }))
    .sort((a, b) => b.month.localeCompare(a.month))

  // An event is listed once per asset it has no price for.
  const events = groupBy(
    reports.flatMap((r) => r.unvalued ?? []),
    (u) => u.eventId ?? ''
  )
  // Two accounts can hold one paper, so it can come in several reports.
  const payers = groupBy(
    reports.flatMap((r) => r.unresolvedPayers ?? []),
    (p) => [p.ref || 'a paper without an id', p.refSource && `at ${p.refSource}`].filter(isText).join(' ')
  )
  return {
    ...add(all),
    months,
    unvaluedEvents: events.map(
      ([, us]) =>
        `${us.map((u) => u.symbol || 'an asset without a symbol').join(', ')}${us[0].executedAt ? ` on ${us[0].executedAt.slice(0, 10)}` : ''}`
    ),
    unresolvedPayers: payers.map(([name, ps]) => `${name}: ${count(ps.reduce((n, p) => n + (p.events ?? 0), 0), 'event')}`),
  }
}

const kindOf = (r: IncomeReportRow): IncomeKind => r.incomeKind ?? 'INCOME_KIND_UNSPECIFIED'
const nameOf = (r: IncomeReportRow) => r.payerSymbol || r.symbol || ''

/** A coupon or a dividend always has a paper behind it; interest or a reward need not. */
const PAID_BY_PAPER: IncomeKind[] = ['INCOME_KIND_COUPON', 'INCOME_KIND_DIVIDEND']

function payerOf(r: IncomeReportRow): string | undefined {
  if (r.payerSymbol) return r.payerSymbol
  if (!r.payerAssetId && PAID_BY_PAPER.includes(kindOf(r))) return 'payer not identified'
}

function incomeRow(key: string, rows: Scaled[], quotes: Set<string | undefined>): IncomeRow {
  const [first] = rows
  const untiedTax = first.incomeKind === 'INCOME_KIND_TAX'
  const kind = KINDS[rank(kindOf(first))][1]
  const payer = payerOf(first)
  const net = sumQuantities(rows.map((r) => ({ amount: r.netAmount ?? '0', decimals: r.decimals ?? 0 })))
  return {
    ...add(rows),
    key,
    untiedTax,
    label: payer ? `${kind}, ${payer}` : kind,
    paid: quotes.has(first.assetId) ? undefined : `${grouped(net)} ${first.symbol || 'of an asset without a symbol'}`,
  }
}

// --- Spending ---

export interface SpendingRow {
  key: string
  label: string
  value: string
  unclassified: boolean
  notes: string[]
}

export interface SpendingMonth {
  month: string
  value: string
  /** Fraction of the month nobody has classified; absent when nothing was spent. */
  unclassifiedShare?: number
  rows: SpendingRow[]
}

export interface Spending {
  months: SpendingMonth[]
  value: string
  oneOff: string
  unclassified: string
  unclassifiedShare?: number
}

export function spending(report: GetSpendingReportResponse): Spending {
  const decimals = report.valueDecimals ?? 0
  const sum = (rows: SpendingReportRow[]) => sumQuantities(rows.map((r) => ({ amount: r.value ?? '0', decimals })))
  const money = (raw?: string) => rawToDecimalString(raw, decimals)
  const months = groupBy(report.rows ?? [], (r) => r.month ?? '')
    .map(([month, rows]): SpendingMonth => {
      const value = sum(rows)
      return {
        month,
        value,
        unclassifiedShare: share(sum(rows.filter((r) => r.unclassified)), value),
        rows: rows.map((r, i) => ({
          key: r.categoryId || `none-${i}`,
          label: r.unclassified ? 'Not classified' : r.categoryName || 'A category without a name',
          value: money(r.value),
          unclassified: Boolean(r.unclassified),
          notes: [
            r.oneOffValue && !isZero(r.oneOffValue) && `${usd(money(r.oneOffValue))} of it one-off`,
            (r.unvaluedEvents ?? 0) > 0 && `${count(r.unvaluedEvents!, 'outflow')} without a price, not in the sum`,
          ].filter(isText),
        })),
      }
    })
    .sort((a, b) => b.month.localeCompare(a.month))
  const [value, unclassified] = [money(report.value), money(report.unclassifiedValue)]
  return { months, value, unclassified, unclassifiedShare: share(unclassified, value), oneOff: money(report.oneOffValue) }
}

const share = (part: string, whole: string) => (isZero(whole) ? undefined : Number(part) / Number(whole))

// --- What the sums lack ---

/** Reasons that mean an account's history was not read, whatever its balances say. */
const NOT_READ = [
  'HEALTH_REASON_KIND_LEDGER_FAILING',
  'HEALTH_REASON_KIND_DISABLED',
  'HEALTH_REASON_KIND_UNREADABLE',
]

/** Accounts in scope whose history is known not to have been read. */
export function unreadIncome(
  portfolioId: string | undefined,
  portfolios: Portfolio[],
  accounts: Account[],
  health: AccountHealthResponse
): string[] {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const left = new Set(portfolios.filter((p) => !inRunway(p)).map((p) => p.id))
  return (health.accounts ?? []).flatMap((h) => {
    const account = byId.get(h.accountId)
    if (account?.type === 'ACCOUNT_TYPE_SERVICE') return []
    // An account whose settings cannot be read is in the health answer only, so
    // its portfolio is not known. It may be the chosen one: said, not dropped.
    const unplaced = Boolean(portfolioId) && !account
    const inScope = portfolioId ? unplaced || account?.portfolioId === portfolioId : !left.has(account?.portfolioId ?? '')
    if (!inScope) return []
    return (h.reasons ?? [])
      .filter((r) => NOT_READ.includes(r.kind))
      .map((r) => {
        const day = r.since?.slice(0, 10)
        const since = day && (r.kind === 'HEALTH_REASON_KIND_LEDGER_FAILING' ? `; last read in full on ${day}` : `, since ${day}`)
        const caveat = unplaced ? '; its portfolio is not known, so it may be missing here' : ''
        return `${h.accountName}: ${r.message}${since ?? ''}${caveat}`
      })
  })
}

export function spendingGaps(report: GetSpendingReportResponse, burn: GetBurnResponse | undefined): string[] {
  const unvalued = report.unvalued ?? []
  const spam = unvalued.filter((u) => !u.priceGap)
  const named = spam.map((u) => u.symbol).filter(isText)
  return [
    ...unvalued
      .filter((u) => u.priceGap)
      .map((u) => `${count(u.events ?? 0, 'outflow')} in ${u.symbol || 'an asset without a symbol'} without a price near the date`),
    spam.length > 0 &&
      `${count(spam.reduce((n, u) => n + (u.events ?? 0), 0), 'outflow')} in assets nothing prices${named.length ? ` (${named.slice(0, 5).join(', ')}${named.length > 5 ? ` and ${named.length - 5} more` : ''})` : ''}`,
    ...(burn?.unread ?? []).map(
      (u) => `${u.accountName ?? u.accountId ?? 'An account'}${u.chain ? ` on ${u.chain}` : ''}: ${u.reason ?? 'its history is not read'}`
    ),
  ].filter(isText)
}

/**
 * Money sent to people the reader shares portfolios with both ways. It is not
 * spending, and it is somebody else's word that the account is theirs, so it is
 * listed for the reader to check.
 */
export function transferLines(t: TransfersToOthers | undefined, decimals = 0): { summary: string; latest: string[] } | undefined {
  if (!t?.events) return undefined
  const value = `${usd(rawToDecimalString(t.value, decimals))} in ${count(t.events, 'transfer')}`
  const unvalued = t.unvaluedEvents ? `, ${t.unvaluedEvents} of them without a price` : ''
  return {
    summary: `${value} to people who share portfolios with you both ways${unvalued}: not counted as spending`,
    latest: (t.latest ?? []).map((l) =>
      [
        l.executedAt?.slice(0, 10) ?? 'an unknown day',
        l.value === undefined ? 'no price' : usd(rawToDecimalString(l.value, decimals)),
        `to ${l.counterparty || 'an unknown address'}`,
      ].join(' ')
    ),
  }
}

/** What is in the sums and may be wrong. */
export function spendingDoubts(report: GetSpendingReportResponse): string[] {
  return [
    ...(report.warnings ?? []),
    (report.parEvents ?? 0) > 0 &&
      `${usd(rawToDecimalString(report.parValue, report.valueDecimals ?? 0))} rests on stablecoins valued at par`,
  ].filter(isText)
}

// --- Words ---

export const usd = (decimal: string) => formatCurrency(decimal as `${number}`, 2)

/** Tax as it moves the net: withheld with a minus, refunded with a plus. */
export function taxText(tax: string): string {
  if (isZero(tax)) return usd('0')
  return tax.startsWith('-') ? `+${usd(tax.slice(1))}` : usd(`-${tax}`)
}

export const percentText = (fraction: number) => `${(fraction * 100).toFixed(0)}%`

export function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

function grouped(decimal: string): string {
  const [whole, fraction] = decimal.split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '')
}

const isText = (line: string | false | undefined | 0): line is string => Boolean(line)

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = out.get(k)
    if (list) list.push(item)
    else out.set(k, [item])
  }
  return [...out]
}
