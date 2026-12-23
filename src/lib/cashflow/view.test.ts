import { describe, expect, it } from 'vitest'
import type { Account, GetIncomeReportResponse, IncomeReportRow, Portfolio } from '@/lib/api/backend-types'
import { income, incomeScopes, spending, spendingDoubts, spendingGaps, taxText, unreadIncome } from './view'

// Invented figures throughout.
const NOV = '2025-11-01T00:00:00Z'
const DEC = '2025-12-01T00:00:00Z'

const row = (rest: Partial<IncomeReportRow>): IncomeReportRow => ({
  month: DEC, incomeKind: 'INCOME_KIND_COUPON', payerAssetId: 'b1', payerSymbol: 'B1',
  assetId: 'rub', symbol: 'RUB', decimals: 2,
  grossAmount: '800000', taxAmount: '104000', netAmount: '696000',
  grossValue: '10000', taxValue: '1300', netValue: '8700',
  ...rest,
})
const tax = (value: string, rest: Partial<IncomeReportRow> = {}) =>
  row({
    incomeKind: 'INCOME_KIND_TAX', payerAssetId: '', payerSymbol: '',
    grossAmount: '0', taxAmount: value, netAmount: String(-Number(value)),
    grossValue: '0', taxValue: value, netValue: String(-Number(value)), ...rest,
  })
const report = (rows: IncomeReportRow[], rest: Partial<GetIncomeReportResponse> = {}): GetIncomeReportResponse => ({
  quoteAssetId: 'usd', valueDecimals: 2, rows, ...rest,
})

describe('income', () => {
  it('takes a tax tied to no payment from the month, not from the coupon', () => {
    const [month] = income([report([tax('2000'), row({})])]).months
    expect(month).toMatchObject({ gross: '100', tax: '33', net: '67' })
    expect(month.rows.map((r) => [r.label, r.net, r.untiedTax])).toEqual([
      ['Coupon, B1', '87', false],
      ['Tax not tied to a payment', '-20', true],
    ])
  })

  it('lets a refund raise the net', () => {
    const [month] = income([report([row({}), tax('-500')])]).months
    expect(month).toMatchObject({ tax: '8', net: '92' })
  })

  it('adds the reports of every scope, one row per payer, newest month first', () => {
    const { months, net } = income([
      report([row({ month: NOV }), row({})]),
      report([row({ decimals: 3, netAmount: '1' })]),
    ])
    expect(months.map((m) => [m.month, m.net, m.rows.length])).toEqual([[DEC, '174', 1], [NOV, '87', 1]])
    expect(months[0].rows[0].paid).toBe('6,960.001 RUB')
    expect(net).toBe('261')
  })

  it('adds amounts a float cannot hold', () => {
    const big = { grossValue: '900719925474099301', taxValue: '0', netValue: '900719925474099301' }
    expect(income([report([row(big)]), report([row(big)])]).net).toBe('18014398509481986.02')
  })

  it('does not repeat an amount paid in the display currency', () => {
    expect(income([report([row({ assetId: 'usd', symbol: 'USD' })])]).months[0].rows[0].paid).toBeUndefined()
  })

  it('tells "nothing had a price" from a zero, and counts an event once', () => {
    const unpriced = row({ grossValue: '0', taxValue: '0', netValue: '0', unvaluedEvents: 1 })
    const at = { eventId: 'e1', executedAt: '2025-12-09T10:00:00Z' }
    const { months, unvaluedEvents, unknown } = income([
      report([unpriced], { unvalued: [{ ...at, symbol: 'AAA' }, { ...at, symbol: 'BBB' }] }),
    ])
    expect(unknown).toBe(true)
    expect(months[0].rows[0].unknown).toBe(true)
    expect(unvaluedEvents).toEqual(['AAA, BBB on 2025-12-09'])
    // Priced in part: the sum stands, and says it is short.
    expect(income([report([row({ unvaluedEvents: 1 })])])).toMatchObject({ unknown: false, unvalued: 1, net: '87' })
    expect(income([report([])])).toMatchObject({ unknown: false, net: '0', months: [] })
  })
})

describe('a payer that is not in the catalogue', () => {
  const unnamed = { payerAssetId: '', payerSymbol: '' }
  const label = (rest: Partial<IncomeReportRow>) => income([report([row({ ...unnamed, ...rest })])]).months[0].rows[0].label

  it('is said on the row of a paper, whose income stays in the sums', () => {
    expect(label({})).toBe('Coupon, payer not identified')
    expect(label({ incomeKind: 'INCOME_KIND_DIVIDEND' })).toBe('Dividend, payer not identified')
    expect(income([report([row(unnamed)])]).net).toBe('87')
  })

  it('is not claimed where there need be no paper, or where one is known without a symbol', () => {
    expect(label({ incomeKind: 'INCOME_KIND_STAKING_REWARD' })).toBe('Staking reward')
    expect(label({ incomeKind: 'INCOME_KIND_TAX' })).toBe('Tax not tied to a payment')
    expect(label({ payerAssetId: 'b9' })).toBe('Coupon')
  })

  it('is listed once with its events from every report', () => {
    const paper = { refSource: 'demo-broker', ref: 'DEMO-PAPER-1' }
    const { unresolvedPayers } = income([
      report([], { unresolvedPayers: [{ ...paper, events: 1 }] }),
      report([], { unresolvedPayers: [{ ...paper, events: 2 }, { refSource: 'demo-broker', ref: 'DEMO-PAPER-2', events: 1 }] }),
    ])
    expect(unresolvedPayers).toEqual(['DEMO-PAPER-1 at demo-broker: 3 events', 'DEMO-PAPER-2 at demo-broker: 1 event'])
  })
})

const stamp = { userId: 'u', createdAt: '', updatedAt: '' }
const portfolios: Portfolio[] = [
  { ...stamp, id: 'main', name: 'Main' },
  { ...stamp, id: 'paper', name: 'Paper', excludedFromTotals: true },
]
const account = (id: string, rest: Partial<Account> = {}): Account => ({
  ...stamp, id, name: id, type: 'ACCOUNT_TYPE_BROKER', ...rest,
})
const accounts = [
  account('in-main', { portfolioId: 'main' }),
  account('in-paper', { portfolioId: 'paper' }),
  account('loose'),
  account('key', { type: 'ACCOUNT_TYPE_SERVICE' }),
]

describe('scope', () => {
  it('covers portfolios in totals and accounts outside any, but no provider key', () => {
    expect(incomeScopes(undefined, portfolios, accounts)).toEqual([{ portfolioId: 'main' }, { accountId: 'loose' }])
    expect(incomeScopes('paper', portfolios, accounts)).toEqual([{ portfolioId: 'paper' }])
  })

  it('names accounts not read within the same scope, and only for reasons about history', () => {
    const failing = { kind: 'HEALTH_REASON_KIND_LEDGER_FAILING', message: 'not read', since: '2025-12-02T05:00:00Z' }
    const health = {
      accounts: accounts.map((a) => ({
        accountId: a.id, accountName: a.name, state: 'HEALTH_STATE_DEGRADED' as const,
        reasons: [failing, { kind: 'HEALTH_REASON_KIND_CHAIN_FAILING', message: 'a chain' }],
      })),
    }
    const line = (id: string) => `${id}: not read; last read in full on 2025-12-02`
    expect(unreadIncome(undefined, portfolios, accounts, health)).toEqual([line('in-main'), line('loose')])
    expect(unreadIncome('paper', portfolios, accounts, health)).toEqual([line('in-paper')])
  })
})

it('keeps an unreadable account in sight under a chosen portfolio, saying its portfolio is not known', () => {
  const health = {
    accounts: [{
      accountId: 'broken', accountName: 'Demo broken', state: 'HEALTH_STATE_UNUSABLE' as const,
      reasons: [{ kind: 'HEALTH_REASON_KIND_UNREADABLE', message: 'settings cannot be read' }],
    }],
  }
  const line = 'Demo broken: settings cannot be read'
  expect(unreadIncome('main', portfolios, accounts, health)).toEqual([
    `${line}; its portfolio is not known, so it may be missing here`,
  ])
  expect(unreadIncome(undefined, portfolios, accounts, health)).toEqual([line])
})

describe('spending', () => {
  it('gives the unclassified share of each month and of the period', () => {
    const s = spending({
      valueDecimals: 2, value: '20000', unclassifiedValue: '2500', oneOffValue: '4000',
      rows: [
        { month: NOV, categoryId: 'c', categoryName: 'Food', value: '10000', oneOffValue: '4000' },
        { month: DEC, categoryId: 'c', categoryName: 'Food', value: '7500' },
        { month: DEC, unclassified: true, value: '2500', unvaluedEvents: 2 },
      ],
    })
    expect(s.unclassifiedShare).toBe(0.125)
    expect(s.months.map((m) => [m.month, m.value, m.unclassifiedShare])).toEqual([[DEC, '100', 0.25], [NOV, '100', 0]])
    expect(s.months[0].rows[1]).toMatchObject({ label: 'Not classified', notes: ['2 outflows without a price, not in the sum'] })
    expect(s.months[1].rows[0].notes).toEqual(['$40.00 of it one-off'])
  })

  it('has no share of nothing', () => {
    expect(spending({ valueDecimals: 2 }).unclassifiedShare).toBeUndefined()
  })

  it('tells real money without a price from tokens nothing prices, and names accounts not read', () => {
    expect(
      spendingGaps(
        { unvalued: [{ symbol: 'AAA', events: 2, priceGap: true }, { symbol: 'SPAM', events: 3 }] },
        { unread: [{ accountName: 'Cold', chain: 'eth', reason: 'not read' }] }
      )
    ).toEqual([
      '2 outflows in AAA without a price near the date',
      '3 outflows in assets nothing prices (SPAM)',
      'Cold on eth: not read',
    ])
  })
})

it('says what in the spending may be wrong', () => {
  expect(spendingDoubts({ valueDecimals: 2, warnings: ['an account cannot be read'], parEvents: 2, parValue: '4000' })).toEqual([
    'an account cannot be read',
    '$40.00 rests on stablecoins valued at par',
  ])
  expect(spendingDoubts({ valueDecimals: 2, parValue: '0' })).toEqual([])
})

it('writes a tax as it moves the net', () => {
  expect(['130', '-10', '0'].map(taxText)).toEqual(['-$130.00', '+$10.00', '$0.00'])
})
