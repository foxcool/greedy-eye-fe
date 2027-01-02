/**
 * What is said about spending that may be the owner's own money: a swap leaves on
 * one chain and comes back on another, and the ledger has nothing that links the
 * two. A guess stays in every sum until its owner confirms it.
 */

import {
  rawToDecimalString,
  type ConfirmSwapResponse,
  type ExpenseCategory,
  type GetBurnResponse,
  type OutflowClassificationResult,
  type PossibleSwaps,
  type SwapArrival,
  type SwapCandidate,
  type SwapSide,
} from '@/lib/api/backend-types'
import { formatExact } from '@/lib/assets/group-position'
import { BURN_WINDOW_MONTHS } from '@/lib/burn'
import { calendarPeriod, type Period } from './period'
import { count, usd } from './view'

export const SWAPS_ID = 'possible-swaps'

const isPositive = (raw: string | undefined) => /[1-9]/.test(raw ?? '')

/** The sum in doubt, for the line beside spending; undefined when there is none. */
export function possibleSwaps(p: PossibleSwaps | undefined, decimals = 0): string | undefined {
  if (!p?.events) return undefined
  const { events, unvaluedEvents = 0 } = p
  const unpriced = unvaluedEvents > 0 && (unvaluedEvents === events ? 'no price' : `${unvaluedEvents} without a price`)
  const figures = [isPositive(p.value) && usd(rawToDecimalString(p.value, decimals)), unpriced].filter(Boolean).join(', ')
  return `${count(events, 'outflow')}${figures && ` (${figures})`} may be swaps`
}

/** The same beside the burn: the part of the monthly figure, or, when it has none, of the months read. */
export function possibleSwapsInBurn(burn: GetBurnResponse | undefined): string | undefined {
  if (burn?.possibleSwaps?.events && burn.monthlyValue && isPositive(burn.observedPossibleSwapValue)) {
    const unpriced = burn.possibleSwaps.unvaluedEvents ?? 0
    const value = usd(rawToDecimalString(burn.observedPossibleSwapValue, burn.valueDecimals))
    return `${value} of it may be swaps${unpriced > 0 ? `, ${unpriced} more without a price` : ''}`
  }
  const sum = possibleSwaps(burn?.possibleSwaps, burn?.valueDecimals)
  return sum && `in ${BURN_WINDOW_MONTHS} months ${sum}`
}

/** The period and the months the burn averages over, as one span. */
export function swapSpan(period: Pick<Period, 'from' | 'to'>, now: Date): { from: string; to: string } {
  const window = {
    from: calendarPeriod('month', now, -BURN_WINDOW_MONTHS).from,
    to: calendarPeriod('month', now).from,
  }
  return {
    from: period.from < window.from ? period.from : window.from,
    to: period.to > window.to ? period.to : window.to,
  }
}

/** Both days included. */
export const spanText = ({ from, to }: { from: string; to: string }) =>
  `${from.slice(0, 10)} to ${new Date(Date.parse(to) - 1).toISOString().slice(0, 10)}`

export const amountText = (side: SwapSide) =>
  (side.amounts ?? [])
    .map((a) => `${formatExact(rawToDecimalString(a.amount, a.decimals))} ${a.symbol || 'of an asset without a symbol'}`)
    .join(' + ') || 'an unknown amount'

/** The backend sends no value when any one of the movements lacks a price. */
export function worthText(side: SwapSide, decimals = 0): string {
  if (side.value !== undefined) return usd(rawToDecimalString(side.value, decimals))
  return (side.amounts?.length ?? 0) > 1 ? 'not all priced' : 'no price'
}

export const placeText = (side: SwapSide) =>
  [side.accountName || 'an account without a name', side.chain].filter(Boolean).join(', ')

export const timeText = (side: SwapSide) =>
  side.executedAt ? `${new Date(side.executedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'an unknown time'

export function delayText({ secondsAfter = '0' }: SwapArrival): string {
  const seconds = Number(secondsAfter)
  return seconds < 60 ? `${seconds} s later` : `${Math.round(seconds / 60)} min later`
}

/**
 * What confirming changes, as the backend planned it. The plan does not say whether
 * the account counts in the reader's spending at all, so neither does this.
 */
export function planText({ swap, valueDecimals }: ConfirmSwapResponse): string {
  if (swap?.arrivalLost) return 'It is out of spending already; this will record what it came back as.'
  const value = swap?.outflow.value
  if (value === undefined) {
    return 'Not everything that left has a price, so spending that counts this account may fall by a sum not known here.'
  }
  const loss = swap?.arrivals?.[0]?.lossValue
  const cost = isPositive(loss) && !loss!.startsWith('-') && `, including the ${usd(rawToDecimalString(loss, valueDecimals))} the swap cost`
  return `Spending that counts this account will fall by ${usd(rawToDecimalString(value, valueDecimals))}${cost || ''}.`
}

/**
 * What recording an outflow as spending changes. It is in the sums already, as not
 * classified, unless it was confirmed once and is out of them.
 */
export function spendingPlanText(
  { kind }: Pick<OutflowClassificationResult, 'kind'>,
  { outflow, arrivalLost }: SwapCandidate,
  decimals: number | undefined,
  category: string
): string {
  if (kind === 'EXPENSE_KIND_OWN_TRANSFER') {
    return 'It went to an address of your own, so it will be recorded as your own transfer and not as spending.'
  }
  const recorded = `It will be recorded as spending under ${category}.`
  if (!arrivalLost) {
    return `${recorded} Spending that counts this account keeps it, and it will no longer be among the possible swaps.`
  }
  return outflow.value === undefined
    ? `${recorded} Not everything that left has a price, so spending that counts this account may rise by a sum not known here.`
    : `${recorded} Spending that counts this account will rise by ${usd(rawToDecimalString(outflow.value, decimals))}.`
}

/** Each category by its place in the tree, subcategories after their own. */
export function categoryOptions(categories: ExpenseCategory[]): { id: string; label: string }[] {
  const nameOf = (c: ExpenseCategory) => c.name || 'A category without a name'
  const ids = new Set(categories.map((c) => c.id))
  return categories
    .filter((c) => !c.parentId || !ids.has(c.parentId))
    .flatMap((top) => [
      { id: top.id, label: nameOf(top) },
      ...categories.filter((c) => c.parentId === top.id).map((c) => ({ id: c.id, label: `${nameOf(top)}: ${nameOf(c)}` })),
    ])
}
