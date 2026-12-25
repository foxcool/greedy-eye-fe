import type { GetRunwayResponse } from '@/lib/api/backend-types'

/**
 * Runway for demo mode, in the shape GetRunway returns. Every figure is
 * invented. The total is the demo portfolio's at its mock prices, so the two
 * widgets agree side by side; the staked positions are the locked part.
 */
export const demoRunway: GetRunwayResponse = {
  quoteAssetId: 'USD',
  valueDecimals: 2,
  calculatedAt: '2026-06-17T09:30:00Z',
  months: { status: 'RUNWAY_STATUS_KNOWN', months: '18.2' },
  monthsWithoutIncome: { status: 'RUNWAY_STATUS_KNOWN', months: '16.6' },
  stableMonths: { status: 'RUNWAY_STATUS_KNOWN', months: '2.4' },
  totalValue: '4009950',
  liquidValue: '3586550',
  lockedValue: '345400',
  unflaggedValue: '78000',
  liquidStableValue: '520000',
  liquidStableShare: '0.1450',
  monthlyIncomeValue: '18000',
  incomeNetValue: '216000',
  incomeFrom: '2025-06-01T00:00:00Z',
  incomeTo: '2026-06-01T00:00:00Z',
  unvaluedIncomeEvents: 2,
  burn: {
    valueDecimals: 2,
    source: 'BURN_SOURCE_OBSERVED',
    monthlyValue: '215000',
    observedMonthlyValue: '215000',
    observedUnclassifiedValue: '38700',
    observedUnclassifiedShare: '0.1800',
    coveredMonths: 5,
  },
  withinBudgets: {
    months: { status: 'RUNWAY_STATUS_KNOWN', months: '22.1' },
    monthlyValue: '180000',
    unbudgetedValue: '30000',
  },
  excludedCount: 2,
  excludedValue: '4200',
  coverage: {
    pricedCount: 22,
    unpricedCount: 1,
    unpriced: [{ symbol: 'DROP', reason: 'UNPRICED_REASON_NO_QUOTE' }],
    pricesAsOf: '2026-06-17T08:00:00Z',
    amountsAsOf: '2026-06-16T21:00:00Z',
  },
  notes: [
    '14.5% of the liquid money is in currencies and listed stablecoins; the rest is counted at market price and may not sell quickly at it',
  ],
}
