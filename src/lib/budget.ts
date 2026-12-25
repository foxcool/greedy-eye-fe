/**
 * The budget of a portfolio against GetSpendingReport of the month, both in the
 * currency of the budget. A budget is a guide: nothing here warns or forecasts.
 */

import { rawToDecimalString, sumQuantities, type GetSpendingReportResponse } from '@/lib/api/backend-types'
import { spendingGaps, usd } from '@/lib/cashflow/view'
import type { Period } from '@/lib/cashflow/period'

const isZero = (decimal: string) => !/[1-9]/.test(decimal)

export interface BudgetMonth {
  /** Absent when nothing was seen and spending of the month may be missing: that zero is no amount. */
  spent?: { value: string; percent: number; left: string; isOver: boolean }
  /** Absent when there is none. One-off is outside spent, unclassified is inside. */
  oneOff?: string
  unclassified?: string
  /** What spent may lack, in words. */
  missing: string[]
  /** Outflows of tokens without any price, when that says nothing against spent. */
  priceless: string[]
}

/**
 * Decimal strings in the currency of the budget, subtracted as integers.
 *
 * A token without any price in dollars is spam sooner than money, and the burn does
 * not count it as a gap either. In another currency a real coin may have no price.
 */
export function budgetMonth(amount: string, report: GetSpendingReportResponse, inDollars: boolean): BudgetMonth {
  const decimals = report.valueDecimals ?? 0
  const [total, oneOff] = [report.value || '0', report.oneOffValue || '0']
  const value = sumQuantities([{ amount: total, decimals }, { amount: `-${oneOff}`, decimals }])
  const left = sumQuantities([
    { amount, decimals: 0 },
    { amount: `-${total}`, decimals },
    { amount: oneOff, decimals },
  ])
  const unvalued = report.unvalued ?? []
  const isSpam = (u: (typeof unvalued)[number]) => inDollars && !u.priceGap
  const unseen = [
    ...spendingGaps({ unvalued: unvalued.filter((u) => !isSpam(u)) }, { unread: report.unread }),
    ...(report.gaps ?? []),
  ]
  const skipped = (report.skippedMovements ?? 0) - (report.undatedSkippedMovements ?? 0)
  // Warnings alone do not hide a zero: they are of what may be counted by mistake,
  // or of no known date, and some never go away. Skipped movements have one too.
  const zeroIsKnown = unseen.length === 0 && skipped <= 0
  const missing = [...unseen, ...(report.warnings ?? [])]
  const part = (raw: string | undefined) => (raw && !isZero(raw) ? rawToDecimalString(raw, decimals) : undefined)
  return {
    spent:
      isZero(value) && !zeroIsKnown
        ? undefined
        : {
            value,
            // Rounded down, so 100% is never said before the budget is reached.
            percent: Math.floor((Number(value) * 100) / Number(amount) + 1e-9),
            left: left.replace('-', ''),
            isOver: left.startsWith('-'),
          },
    oneOff: part(report.oneOffValue),
    unclassified: part(report.unclassifiedValue),
    missing,
    priceless: spendingGaps({ unvalued: unvalued.filter(isSpam) }, undefined),
  }
}

/** How much of the period has passed, 0 to 1. */
export function elapsed({ from, to }: Period, now: Date): number {
  const [start, end] = [Date.parse(from), Date.parse(to)]
  return Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)))
}

export const isDollar = (symbol: string | undefined) => symbol?.toUpperCase() === 'USD'

export function moneyIn(decimal: string, symbol: string | undefined): string {
  if (isDollar(symbol)) return usd(decimal)
  // Two digits would show a budget of 0.05 BTC as nearly nothing.
  const small = !isZero(decimal) && Math.abs(Number(decimal)) < 1
  const text = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: small ? 8 : 2,
  }).format(decimal as `${number}`)
  return symbol ? `${text} ${symbol.toUpperCase()}` : text
}

export interface BudgetProblem {
  field: 'amount' | 'currency'
  message: string
}

/** Why the backend would refuse this budget, or undefined when it would not. */
export function budgetProblem({ amount, currency }: { amount: string; currency: string }): BudgetProblem | undefined {
  if (!/^\d{1,50}(\.\d{1,36})?$/.test(amount)) {
    return {
      field: 'amount',
      message: 'Enter the amount as a plain number, with a point for the fraction: 2500 or 2500.50',
    }
  }
  if (isZero(amount)) return { field: 'amount', message: 'The amount must be above zero' }
  if (!currency) return { field: 'currency', message: 'Enter the currency' }
}
