import type {
  Account,
  AccountHealthResponse,
  GetIncomeReportResponse,
  GetSpendingReportResponse,
  IncomeReportRow,
  SpendingReportRow,
} from '@/lib/api/backend-types'

// Cash flow for demo mode, in the shapes the two reports return. Every figure,
// payer and account is invented. The months are the six up to the current one,
// so that the page's default period has something in it.

const MONTHS = 6
const RUB_PER_USD = 80

function recentMonths(from: string, to: string): string[] {
  const now = new Date()
  return Array.from({ length: MONTHS }, (_, i) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString()
  ).filter((m) => m >= new Date(from).toISOString() && m < new Date(to).toISOString())
}

const cents = (usd: number) => String(Math.round(usd * 100))

// Paid in roubles, amounts in kopecks.
function rub(month: string, incomeKind: IncomeReportRow['incomeKind'], payer: string, gross: number, tax: number): IncomeReportRow {
  return {
    month, incomeKind, assetId: 'demo-rub', symbol: 'RUB', decimals: 2,
    payerAssetId: payer && `demo-${payer}`, payerSymbol: payer,
    grossAmount: cents(gross), taxAmount: cents(tax), netAmount: cents(gross - tax),
    grossValue: cents(gross / RUB_PER_USD), taxValue: cents(tax / RUB_PER_USD),
    netValue: String(Number(cents(gross / RUB_PER_USD)) - Number(cents(tax / RUB_PER_USD))),
  }
}

export function demoIncome(from: string, to: string): GetIncomeReportResponse {
  const months = recentMonths(from, to)
  const rows = months.flatMap((month, i): IncomeReportRow[] => [
    rub(month, 'INCOME_KIND_COUPON', 'DEMO-B1', 12400 + i * 400, 1612 + i * 52),
    ...(i % 3 === 1 ? [rub(month, 'INCOME_KIND_DIVIDEND', 'DEMO-S1', 8000, 1040)] : []),
    ...(i % 3 === 2 ? [rub(month, 'INCOME_KIND_TAX', '', 0, i === 2 ? 1300 : -100)] : []),
    {
      month, incomeKind: 'INCOME_KIND_STAKING_REWARD', assetId: 'demo-deth', symbol: 'dETH', decimals: 6,
      grossAmount: '41000', taxAmount: '0', netAmount: '41000',
      ...(i === 0
        ? { grossValue: '0', taxValue: '0', netValue: '0', unvaluedEvents: 2 }
        : { grossValue: '12300', taxValue: '0', netValue: '12300' }),
    },
  ])
  const unpriced = months.find((_, i) => i === 0)
  return {
    quoteAssetId: 'demo-usd',
    valueDecimals: 2,
    rows,
    unvalued: unpriced
      ? [
          { eventId: 'demo-1', executedAt: unpriced, assetId: 'demo-deth', symbol: 'dETH' },
          { eventId: 'demo-2', executedAt: unpriced, assetId: 'demo-deth', symbol: 'dETH' },
        ]
      : [],
  }
}

export function demoSpending(from: string, to: string): GetSpendingReportResponse {
  const rows = recentMonths(from, to).flatMap((month, i): SpendingReportRow[] => [
    { month, categoryId: 'demo-rent', categoryName: 'Housing', value: '95000' },
    { month, categoryId: 'demo-food', categoryName: 'Food', value: String(48000 + i * 1500) },
    ...(i === 1 ? [{ month, categoryId: 'demo-travel', categoryName: 'Travel', value: '60000', oneOffValue: '60000' }] : []),
    { month, unclassified: true, value: String(38700 - i * 4000), unvaluedEvents: i === 0 ? 1 : 0 },
  ])
  const sum = (field: 'value' | 'oneOffValue', of = rows) => String(of.reduce((n, r) => n + Number(r[field] ?? 0), 0))
  return {
    valueDecimals: 2,
    rows,
    value: sum('value'),
    oneOffValue: sum('oneOffValue'),
    unclassifiedValue: sum('value', rows.filter((r) => r.unclassified)),
    unvalued: rows.some((r) => r.unvaluedEvents) ? [{ symbol: 'dETH', events: 1, priceGap: true }] : [],
  }
}

const STAMP = { userId: 'demo', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }

export const demoAccounts: Account[] = [
  { ...STAMP, id: 'demo-broker', name: 'Demo broker', type: 'ACCOUNT_TYPE_BROKER' },
]

export const demoHealth: AccountHealthResponse = {
  accounts: [
    {
      accountId: 'demo-broker',
      accountName: 'Demo broker',
      state: 'HEALTH_STATE_DEGRADED',
      reasons: [
        {
          kind: 'HEALTH_REASON_KIND_LEDGER_FAILING',
          message: 'its history was not read on the latest sync; the ledger may lack what was paid since',
          since: '2026-06-12T00:00:00Z',
        },
      ],
    },
  ],
}
