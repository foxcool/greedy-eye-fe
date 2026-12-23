import { rawToDecimalString } from '@/lib/api/backend-types'
import { formatCurrency } from '@/lib/mocks'

/**
 * The setting that holds the monthly burn set by hand:
 * {"monthly_amount": "2500", "currency": "USD"}. An empty object means none is
 * set. The backend refuses any other field or a number that is not text.
 */
export const BURN_SETTING_KEY = 'burn.v1'

export interface ManualBurn {
  /** Plain decimal text, as typed: a float would change what the person set. */
  amount: string
  currency: string
}

export function burnSettingValue(burn: ManualBurn | null): object {
  return burn ? { monthly_amount: burn.amount, currency: burn.currency } : {}
}

export interface BurnProblem {
  field: keyof ManualBurn
  message: string
}

/** Why the backend would refuse this figure, or undefined when it would not. */
export function burnProblem({ amount, currency }: ManualBurn): BurnProblem | undefined {
  if (!/^\d{1,50}(\.\d{1,36})?$/.test(amount)) {
    return {
      field: 'amount',
      message: 'Enter the amount as a plain number, with a point for the fraction: 2500 or 2500.50',
    }
  }
  if (!/[1-9]/.test(amount)) return { field: 'amount', message: 'The amount must be above zero' }
  if (!currency) return { field: 'currency', message: 'Enter the currency' }
}

/** The months GetBurn averages over; coveredMonths counts within them. */
export const BURN_WINDOW_MONTHS = 6

/** An absent value is a dash: rendering it as zero would state an amount. */
export function money(raw: string | undefined, decimals: number | undefined): string {
  if (!raw) return '—'
  return formatCurrency(rawToDecimalString(raw, decimals ?? 0) as `${number}`, 2)
}
