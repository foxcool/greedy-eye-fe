import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CashflowPage } from './cashflow-page'

const mode = vi.hoisted(() => ({ DEMO_MODE: false, USE_BACKEND: true }))
vi.mock('@/lib/config/data-source', () => mode)

// Invented answers, by RPC. A string is a refusal.
let answers: Record<string, unknown>
let sent: { method: string; body: Record<string, unknown> }[]

const thisYear = new Date().getUTCFullYear()
const month = `${thisYear}-01-01T00:00:00Z`

const REPORT = {
  quoteAssetId: 'usd', valueDecimals: 2,
  rows: [
    {
      month, incomeKind: 'INCOME_KIND_COUPON', payerAssetId: 'b', payerSymbol: 'B1', assetId: 'rub', symbol: 'RUB', decimals: 2,
      grossAmount: '800000', taxAmount: '104000', netAmount: '696000', grossValue: '10000', taxValue: '1300', netValue: '8700',
    },
    {
      month, incomeKind: 'INCOME_KIND_TAX', assetId: 'rub', symbol: 'RUB', decimals: 2,
      grossAmount: '0', taxAmount: '160000', netAmount: '-160000', grossValue: '0', taxValue: '2000', netValue: '-2000',
    },
  ],
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  mode.DEMO_MODE = false
  sent = []
  answers = {
    ListPortfolios: { portfolios: [{ id: 'p1', name: 'Bonds' }] },
    ListAccounts: { accounts: [{ id: 'a1', name: 'Broker one', type: 'ACCOUNT_TYPE_BROKER', portfolioId: 'p1' }] },
    GetAccountHealth: { accounts: [] },
    GetIncomeReport: REPORT,
    GetSpendingReport: {
      valueDecimals: 2, value: '20000', unclassifiedValue: '5000', oneOffValue: '0',
      rows: [
        { month, categoryId: 'c', categoryName: 'Food', value: '15000' },
        { month, unclassified: true, value: '5000' },
      ],
    },
    GetRunway: { valueDecimals: 2, months: { status: 'RUNWAY_STATUS_KNOWN', months: '9.5' }, burn: { valueDecimals: 2 } },
  }
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const method = String(input).split('/').pop()!
    sent.push({ method, body: JSON.parse(String(init?.body ?? '{}')) })
    const answer = answers[method]
    if (typeof answer === 'string') return new Response(JSON.stringify({ message: answer }), { status: 400 })
    return new Response(JSON.stringify(answer))
  })
})

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CashflowPage />
    </QueryClientProvider>
  )
}
const region = async (name: string) => within(await screen.findByRole('region', { name }))
const incomeRequests = () => sent.filter((s) => s.method === 'GetIncomeReport').map((s) => s.body)

describe('CashflowPage', () => {
  it('shows gross, tax and net by month, the untied tax in a row of its own', async () => {
    show()
    const table = within(await screen.findByRole('table', { name: 'Income by month' }))
    const figures = (name: RegExp) =>
      within(table.getByRole('row', { name })).getAllByRole('cell').slice(-3).map((c) => c.firstChild?.textContent)
    expect(figures(/^January/)).toEqual(['$100.00', '-$33.00', '$67.00'])
    expect(figures(/^Coupon, B1/)).toEqual(['$100.00', '-$13.00', '$87.00'])
    expect(figures(/^Tax not tied/)).toEqual(['—', '-$20.00', '-$20.00'])
    expect(table.getByText('6,960 RUB')).toBeInTheDocument()
  })

  it('shows spending beside it, with the share nobody has classified', async () => {
    show()
    const spending = await region('Spending by month')
    expect(await spending.findByText('25% not classified')).toBeInTheDocument()
    expect(spending.getByText('Not classified')).toBeInTheDocument()
    expect(screen.getByText('25% not classified ($50.00), may be transfers')).toBeInTheDocument()
  })

  it('shows the real runway', async () => {
    show()
    expect(await screen.findByText('9.5 months')).toBeInTheDocument()
  })

  it('names under the sums what they leave out', async () => {
    answers.GetIncomeReport = { ...REPORT, unvalued: [{ eventId: 'e', symbol: 'AAA', executedAt: `${thisYear}-01-09T00:00:00Z` }] }
    answers.GetAccountHealth = {
      accounts: [{
        accountId: 'a1', accountName: 'Broker one', state: 'HEALTH_STATE_DEGRADED',
        reasons: [{ kind: 'HEALTH_REASON_KIND_LEDGER_FAILING', message: 'history not read' }],
      }],
    }
    show()
    const income = await region('Income by month')
    expect(await income.findByText(`No price on its date: AAA on ${thisYear}-01-09`)).toBeInTheDocument()
    expect(await income.findByText('Broker one: history not read')).toBeInTheDocument()
    expect(screen.getByText('1 event without a price, not in the sum')).toBeInTheDocument()
    expect(screen.getByText('1 account not read')).toBeInTheDocument()
  })

  it('names a payer that is not in the catalogue, apart from what the sums lack', async () => {
    const [coupon] = REPORT.rows
    answers.GetIncomeReport = {
      ...REPORT,
      rows: [{ ...coupon, payerAssetId: undefined, payerSymbol: undefined }],
      unresolvedPayers: [{ refSource: 'demo-broker', ref: 'DEMO-PAPER-1', events: 1 }],
    }
    show()
    const income = await region('Income by month')
    expect(await income.findByText('Coupon, payer not identified')).toBeInTheDocument()
    expect(income.getByText('In the sums, payer not in the catalogue')).toBeInTheDocument()
    expect(income.getByText('DEMO-PAPER-1 at demo-broker: 1 event')).toBeInTheDocument()
    expect(income.queryByText('Not in these sums')).toBeNull()
  })

  it('says it does not know what was read when the health check fails', async () => {
    answers.GetAccountHealth = 'health is down'
    show()
    expect(await screen.findByText('Whether every account was read is not known: health is down')).toBeInTheDocument()
  })

  it('shows no sum at all when one of the reports fails, and keeps the rest', async () => {
    answers.GetIncomeReport = 'report refused'
    show()
    expect(await screen.findByText('Income unavailable: report refused')).toBeInTheDocument()
    expect(screen.getByText('Unavailable: report refused')).toBeInTheDocument()
    expect(await screen.findByText('Food')).toBeInTheDocument()
  })

  it('says a period is empty', async () => {
    answers.GetIncomeReport = {}
    answers.GetSpendingReport = {}
    show()
    expect(await screen.findByText(`No income is on record for ${thisYear}.`)).toBeInTheDocument()
    expect(await screen.findByText(`No spending is on record for ${thisYear}.`)).toBeInTheDocument()
    // Not a zero: nothing recorded is not nothing paid.
    expect(screen.getAllByText('none on record')).toHaveLength(2)
    expect(screen.queryByText('$0.00')).toBeNull()
  })

  it('asks for the chosen portfolio and period', async () => {
    show()
    await screen.findByRole('table', { name: 'Income by month' })
    expect(incomeRequests()).toEqual([
      { portfolioId: 'p1', from: `${thisYear}-01-01T00:00:00.000Z`, to: `${thisYear + 1}-01-01T00:00:00.000Z`, quoteAssetId: 'usd' },
    ])
    await userEvent.click(screen.getByRole('button', { name: 'Previous year' }))
    await waitFor(() => expect(incomeRequests().at(-1)).toMatchObject({ from: `${thisYear - 1}-01-01T00:00:00.000Z` }))
  })

  it('never colours a sum as a market move', async () => {
    show()
    const table = await screen.findByRole('table', { name: 'Income by month' })
    expect(table.innerHTML).not.toMatch(/green|red-|ge-up|ge-down|destructive/)
  })
})

it('renders from demo data, marked as such, without asking for a report', async () => {
  mode.DEMO_MODE = true
  show()
  expect(screen.getByText('Demo · invented data')).toBeInTheDocument()
  expect((await screen.findAllByText('Coupon, DEMO-B1')).length).toBeGreaterThan(0)
  expect(sent.filter((s) => /Report|Runway/.test(s.method))).toEqual([])
})
