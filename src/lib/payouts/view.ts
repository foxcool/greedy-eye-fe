/**
 * What the payouts widget says about GetUpcomingPayouts, apart from how it is drawn.
 *
 * It is a plan of the source and not income, a promise or advice. Currencies are
 * never added together, an unknown amount is said in words and counted beside the
 * total, and a bond offer is not a payout.
 */

import {
  sumQuantities,
  type BondOffer,
  type GetUpcomingPayoutsResponse,
  type PayoutGap,
  type PayoutPaper,
  type PayoutTax,
  type UpcomingPayout,
} from '@/lib/api/backend-types'
import { isDollar, moneyIn } from '@/lib/budget'
import { count } from '@/lib/cashflow/view'
import { isMissingCall, portfolioRefusal } from '@/lib/portfolios/access'
import { sourceLabel } from '@/lib/yields/view'

const DEFAULT_DAYS = 90
const MAX_DAYS = 365

/** The days of a saved widget; the default for what the backend would refuse. */
export function payoutDays(param: string | undefined): number {
  const days = Number(param)
  return Number.isInteger(days) && days >= 1 && days <= MAX_DAYS ? days : DEFAULT_DAYS
}

/** The form of an ISIN. Exchange codes of bonds have it too, and blocked papers have the ISIN for a ticker. */
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/

/** The symbol, when it is a code that says less than the name does; undefined for a ticker. */
export function codeBehindName(paper: PayoutPaper | undefined): string | undefined {
  const name = paper?.name?.trim()
  return name && name !== paper?.symbol && ISIN.test(paper?.symbol ?? '') ? paper?.symbol : undefined
}

export const paperLabel = (paper: PayoutPaper | undefined) =>
  (!codeBehindName(paper) && paper?.symbol?.trim()) || paper?.name?.trim() || 'unnamed paper'

/** The source as the reader knows it, or a word that fits any. */
const sourceName = (data: GetUpcomingPayoutsResponse) => (data.source ? sourceLabel(data.source) : 'the source')

// --- One payout ---

export const isCancelled = (p: UpcomingPayout) => p.status === 'PAYOUT_STATUS_CANCELLED'
export const isUnconfirmed = (p: UpcomingPayout) => p.status === 'PAYOUT_STATUS_NOT_CONFIRMED'

export function kindText(p: UpcomingPayout): string {
  if (p.kind === 'PAYOUT_KIND_COUPON') return 'Coupon'
  const kind = p.kind === 'PAYOUT_KIND_DIVIDEND' ? 'Dividend' : 'Payout'
  // Declared is the ordinary case and goes without a word; not confirmed and
  // cancelled have a mark of their own.
  const known = p.status === 'PAYOUT_STATUS_DECLARED' || isCancelled(p) || isUnconfirmed(p)
  return known ? kind : `${kind}, status not stated`
}

// The shared format rounds to its last digit; a known amount must not read as none.
function money(decimal: string, currency: string | undefined): string {
  const text = moneyIn(decimal, currency)
  if (/[1-9]/.test(text) || !/[1-9]/.test(decimal)) return text
  return isDollar(currency) ? '<$0.01' : `<${moneyIn('0.00000001', currency)}`
}

export function amountText(p: UpcomingPayout): { amount: string; known: boolean } {
  if (isCancelled(p)) return { amount: 'not to be paid', known: false }
  if (p.amountIfHeld === undefined) return { amount: 'amount not known', known: false }
  return {
    amount: p.currency ? money(p.amountIfHeld, p.currency) : `${money(p.amountIfHeld, undefined)}, currency not stated`,
    known: true,
  }
}

/** What about the dates changes how the row is to be read; undefined in the ordinary case. */
export function dateWarning(p: UpcomingPayout): string | undefined {
  if (p.dateBasis === 'PAYOUT_DATE_BASIS_RECORD') {
    if (!p.recordDatePassed) return 'by record date; payment date not stated'
    // The backend lists it for weeks after that day, by when it has been paid as a rule.
    return `by record date, now passed${isCancelled(p) ? '' : '; may have been paid already'}`
  }
  if (p.recordDatePassed) return 'record date has passed'
  // After the record date this adds nothing. Before it has passed it is not shown at
  // all: a day to buy by would read as advice.
  if (p.lastBuyDatePassed) return 'last day to buy has passed'
}

/** The dates themselves, for the unfolded list; undefined when the row has said them. */
export function recordText(p: UpcomingPayout): string | undefined {
  if (p.dateBasis === 'PAYOUT_DATE_BASIS_RECORD') return p.recordDatePassed ? 'Payment date not stated' : undefined
  const lastBuy = p.lastBuyDate && p.lastBuyDatePassed ? `, last day to buy ${p.lastBuyDate}` : ''
  return `Record date ${p.recordDate ?? 'not stated'}${lastBuy}`
}

// --- Tax ---

const TAX: Partial<Record<PayoutTax, string>> = {
  PAYOUT_TAX_BEFORE: 'before tax',
  PAYOUT_TAX_AFTER: 'after tax',
}
export const taxText = (p: UpcomingPayout) => TAX[p.tax ?? 'PAYOUT_TAX_UNSPECIFIED'] ?? 'tax not stated'

/** What most of the amounts say of tax. It is said once, and only rows that differ repeat theirs. */
export function commonTax(payouts: UpcomingPayout[]): string | undefined {
  const counts = new Map<string, number>()
  for (const p of payouts.filter(hasAmount)) counts.set(taxText(p), (counts.get(taxText(p)) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

const hasAmount = (p: UpcomingPayout) => amountText(p).known

// --- Totals ---

export interface Totals {
  /** One per currency, over the known amounts; never added together. */
  amounts: string[]
  /** What the amounts are, how much is not confirmed or past its record date, and how many payouts are in none. */
  notes: string[]
}

export function totals(payouts: UpcomingPayout[]): Totals {
  const expected = payouts.filter((p) => !isCancelled(p))
  const known = expected.filter(isSummable)
  const perCurrency = (of: Summable[]) =>
    [...new Set(of.map((p) => p.currency))]
      .sort()
      .map((currency) => money(sum(of.filter((p) => p.currency === currency)), currency))
  const tax = commonTax(payouts)
  const otherTax = payouts.filter((p) => hasAmount(p) && taxText(p) !== tax).length
  const unconfirmed = perCurrency(known.filter(isUnconfirmed))
  const recordPassed = perCurrency(known.filter((p) => p.recordDatePassed))
  const unknown = expected.length - known.length
  const cancelled = payouts.length - expected.length
  const leftOut = [unknown > 0 && `${count(unknown, 'amount')} unknown`, cancelled > 0 && `${cancelled} cancelled`].filter(Boolean)
  return {
    amounts: perCurrency(known),
    notes: [
      known.length > 0 && `at today's quantity, ${tax}${otherTax > 0 ? ` except ${count(otherTax, 'payout')}` : ''}`,
      unconfirmed.length > 0 && `${unconfirmed.join(' and ')} not confirmed`,
      recordPassed.length > 0 && `${recordPassed.join(' and ')} past the record date`,
      leftOut.length > 0 && `not counted: ${leftOut.join(', ')}`,
    ].filter((note) => note !== false),
  }
}

type Summable = UpcomingPayout & { amountIfHeld: string; currency: string }
const isSummable = (p: UpcomingPayout): p is Summable => p.amountIfHeld !== undefined && Boolean(p.currency)

const sum = (payouts: Summable[]) => sumQuantities(payouts.map((p) => ({ amount: p.amountIfHeld, decimals: 0 })))

// --- Offers ---

export interface OfferDay {
  assetId: string
  date: string
  /** The source's own codes; a bond may have two sorts on one day. */
  codes: string[]
}

export function offerDays(offers: BondOffer[]): OfferDay[] {
  const days = new Map<string, OfferDay>()
  for (const { assetId, date, sourceType } of offers) {
    const key = `${date} ${assetId}`
    const day = days.get(key) ?? { assetId, date, codes: [] }
    if (sourceType && !day.codes.includes(sourceType)) day.codes.push(sourceType)
    days.set(key, day)
  }
  return [...days.values()]
}

// --- Papers whose payouts are not known, or may be out of date ---

export interface PaperGaps {
  /** How many papers. */
  summary: string
  /** Why, with the papers of each reason. */
  lines: string[]
}

function reason(gap: PayoutGap | undefined, source: string): string {
  switch (gap) {
    case 'PAYOUT_GAP_NOT_BOUND':
      return `not tied to a paper of ${source}`
    case 'PAYOUT_GAP_NOT_READ_YET':
      return 'not read yet'
    case 'PAYOUT_GAP_UNREADABLE':
      return `${source} failed to answer`
    case 'PAYOUT_GAP_UNKNOWN_PAPER':
      return `not known to ${source}`
    case 'PAYOUT_GAP_NO_ACCOUNT':
      return `this server has no usable ${source} account`
    default:
      return 'reason not given'
  }
}

/** Papers with no schedule or an old one, or undefined when there are none. */
export function paperGaps(data: GetUpcomingPayoutsResponse): PaperGaps | undefined {
  const papers = data.papers ?? []
  const missing = papers.filter((p) => !p.readAt)
  // A failed renewal of a schedule that is still fresh is not worth a word.
  const old = papers.filter((p) => p.readAt && p.stale)
  if (missing.length + old.length === 0) return undefined

  const byReason = new Map<string, string[]>()
  const add = (why: string, p: PayoutPaper, read?: string) => {
    // Plain text with no link to the paper, so the code stands here.
    const aside = [codeBehindName(p), read].filter(Boolean).join(', ')
    byReason.set(why, [...(byReason.get(why) ?? []), paperLabel(p) + (aside && ` (${aside})`)])
  }
  const source = sourceName(data)
  for (const p of missing) add(`No schedule, ${reason(p.gap, source)}`, p)
  for (const p of old) add(`More than 7 days old, ${reason(p.gap, source)}`, p, `read ${p.readAt?.slice(0, 10)}`)
  const what = [missing.length > 0 && 'missing', old.length > 0 && 'old'].filter(Boolean).join(' or ')
  return {
    summary: `${missing.length + old.length} of ${count(papers.length, 'paper')}: schedule ${what}`,
    lines: [...byReason].map(([why, names]) => `${why}: ${names.join(', ')}`),
  }
}

// --- Nothing to list ---

/** Why there are no payouts, or undefined when there are. "None" is said only of schedules that were read. */
export function emptyReason(data: GetUpcomingPayoutsResponse): string | undefined {
  if (data.turnedOff) return `Payout schedules from ${sourceName(data)} are turned off on this server.`
  if (data.payouts?.length) return undefined
  const papers = data.papers ?? []
  if (papers.length === 0) return 'No shares, funds or bonds held here.'
  const read = papers.filter((p) => p.readAt).length
  if (read === 0) return 'Not known: no paper held here has a schedule.'
  const days = data.fromDate && data.toDate ? `from ${data.fromDate} to ${data.toDate}` : 'in these days'
  return read === papers.length
    ? `No dividends or coupons ${days}.`
    : `No dividends or coupons ${days} from the ${count(read, 'paper')} with a schedule.`
}

/** How the figures come about, for whoever asks. */
export function countingNotes(data: GetUpcomingPayoutsResponse): string[] {
  return [
    `Dates and amounts per paper are those of ${sourceName(data)}. This is a plan, not income.`,
    'An amount is for the quantity held today. What is paid goes by the quantity held on the record date.',
    'After the record date has passed, papers bought since earn nothing, and papers sold since still do.',
    ...(data.payouts?.some((p) => p.dateBasis === 'PAYOUT_DATE_BASIS_RECORD')
      ? ['A dividend with no payment date stated stands at its record date. Once that has passed, it may have been paid already and is still in the totals.']
      : []),
    'The totals cover every payout of the period, shown or folded.',
    'A dividend without a mark is declared.',
    ...(data.papers?.some((p) => p.type === 'ASSET_TYPE_BOND') ? ['Repayments of a bond are not listed.'] : []),
  ]
}

export function payoutsProblem(error: Error, portfolioId: string | undefined): string {
  if (isMissingCall(error)) return 'This backend version does not list upcoming payouts.'
  return `Payouts unavailable: ${portfolioId ? portfolioRefusal(error) : error.message}`
}
