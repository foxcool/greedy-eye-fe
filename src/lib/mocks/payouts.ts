import type { GetUpcomingPayoutsResponse, PayoutPaper, UpcomingPayout } from '@/lib/api/backend-types'

// Upcoming payouts for demo mode, in the shape GetUpcomingPayouts returns. Every
// paper, amount and date is invented. Dates are counted from today, so that the
// widget always has something ahead, and cover what it has to say: a dividend with
// no payment date, one not confirmed, one cancelled, a coupon of unknown amount, an
// offer, and papers with an old schedule or none.

const DAY_MS = 86_400_000

const PAPERS: (PayoutPaper & { quantity: string; readDaysAgo?: number })[] = [
  { assetId: 'demo-b1', symbol: 'DEMO-B1', name: 'Demo Issuer A 01', type: 'ASSET_TYPE_BOND', quantity: '20', readDaysAgo: 0 },
  { assetId: 'demo-b2', symbol: 'DEMO-B2', name: 'Demo Issuer B 02, floating', type: 'ASSET_TYPE_BOND', quantity: '15', readDaysAgo: 0 },
  { assetId: 'demo-f1', symbol: 'DEMO-F1', name: 'Example Income Fund', type: 'ASSET_TYPE_FUND', quantity: '50', readDaysAgo: 0 },
  { assetId: 'demo-s1', symbol: 'DEMO-S1', name: 'Demo Shipping', type: 'ASSET_TYPE_STOCK', quantity: '100', readDaysAgo: 0 },
  { assetId: 'demo-s2', symbol: 'DEMO-S2', name: 'Sample Software', type: 'ASSET_TYPE_STOCK', quantity: '40', readDaysAgo: 0 },
  {
    assetId: 'demo-s3', symbol: 'DEMO-S3', name: 'Example Retail', type: 'ASSET_TYPE_STOCK', quantity: '60', readDaysAgo: 9,
    stale: true, gap: 'PAYOUT_GAP_UNREADABLE',
  },
  { assetId: 'demo-s4', symbol: 'DEMO-S4', name: 'Sample Mining', type: 'ASSET_TYPE_STOCK', quantity: '10', gap: 'PAYOUT_GAP_NOT_READ_YET' },
  { assetId: 'demo-s5', symbol: 'DEMO-S5', name: 'Demo Foods', type: 'ASSET_TYPE_STOCK', quantity: '5', gap: 'PAYOUT_GAP_NOT_BOUND' },
]

interface DemoPayout {
  assetId: string
  /** Days from today. */
  pays?: number
  record: number
  lastBuy?: number
  perPaper?: number
  currency?: string
  rest?: Partial<UpcomingPayout>
}

const COUPON = { kind: 'PAYOUT_KIND_COUPON', status: 'PAYOUT_STATUS_SCHEDULED' } as const

const PAYOUTS: DemoPayout[] = [
  { assetId: 'demo-s1', record: -12, lastBuy: -13, perPaper: 18.4 },
  { assetId: 'demo-b1', pays: 4, record: 3, perPaper: 36.15, rest: COUPON },
  { assetId: 'demo-s2', pays: 11, record: 1, lastBuy: -1, perPaper: 0.42, currency: 'USD' },
  { assetId: 'demo-s3', pays: 19, record: 9, lastBuy: 8, perPaper: 9.5, rest: { status: 'PAYOUT_STATUS_NOT_CONFIRMED' } },
  { assetId: 'demo-b2', pays: 26, record: 25, rest: COUPON },
  { assetId: 'demo-s1', pays: 33, record: 20, perPaper: 4, rest: { status: 'PAYOUT_STATUS_CANCELLED' } },
  { assetId: 'demo-f1', pays: 41, record: 34, lastBuy: 33, perPaper: 12.6, rest: { tax: 'PAYOUT_TAX_NOT_STATED' } },
  { assetId: 'demo-b1', pays: 95, record: 94, perPaper: 36.15, rest: COUPON },
  { assetId: 'demo-b2', pays: 117, record: 116, rest: COUPON },
  { assetId: 'demo-b1', pays: 186, record: 185, perPaper: 36.15, rest: COUPON },
]

const OFFER_IN = 47

/** What the backend would answer for this many days. */
export function demoPayouts(days: number, now = new Date()): GetUpcomingPayoutsResponse {
  const day = (offset: number) => new Date(now.getTime() + offset * DAY_MS).toISOString().slice(0, 10)
  const quantity = (assetId: string) => Number(PAPERS.find((p) => p.assetId === assetId)?.quantity)
  return {
    source: 'tinvest',
    fromDate: day(0),
    toDate: day(days - 1),
    payouts: PAYOUTS.filter((p) => (p.pays ?? p.record) < days).map(
      ({ assetId, pays, record, lastBuy, perPaper, currency = 'RUB', rest }): UpcomingPayout => ({
        assetId,
        kind: 'PAYOUT_KIND_DIVIDEND',
        status: 'PAYOUT_STATUS_DECLARED',
        date: day(pays ?? record),
        dateBasis: pays === undefined ? 'PAYOUT_DATE_BASIS_RECORD' : 'PAYOUT_DATE_BASIS_PAYMENT',
        ...(pays !== undefined && { paymentDate: day(pays) }),
        recordDate: day(record),
        recordDatePassed: record < 0,
        ...(lastBuy !== undefined && { lastBuyDate: day(lastBuy), lastBuyDatePassed: lastBuy < 0 }),
        ...(perPaper !== undefined && { amountPerPaper: String(perPaper), currency }),
        ...(perPaper !== undefined &&
          rest?.status !== 'PAYOUT_STATUS_CANCELLED' && { amountIfHeld: (perPaper * quantity(assetId)).toFixed(2) }),
        tax: perPaper === undefined ? 'PAYOUT_TAX_NOT_STATED' : 'PAYOUT_TAX_BEFORE',
        ...rest,
      })
    ),
    offers: OFFER_IN < days ? [{ assetId: 'demo-b2', date: day(OFFER_IN), sourceType: 'O' }] : [],
    papers: PAPERS.map(({ readDaysAgo, ...paper }) => ({
      ...paper,
      ...(readDaysAgo !== undefined && { readAt: new Date(now.getTime() - readDaysAgo * DAY_MS).toISOString() }),
    })),
  }
}
