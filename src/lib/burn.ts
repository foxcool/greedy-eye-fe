import { rawToDecimalString } from '@/lib/api/backend-types'
import { formatCurrency } from '@/lib/mocks'

/** The months GetBurn averages over; coveredMonths counts within them. */
export const BURN_WINDOW_MONTHS = 6

/** An absent value is a dash: rendering it as zero would state an amount. */
export function money(raw: string | undefined, decimals: number | undefined): string {
  if (!raw) return '—'
  return formatCurrency(rawToDecimalString(raw, decimals ?? 0) as `${number}`, 2)
}
