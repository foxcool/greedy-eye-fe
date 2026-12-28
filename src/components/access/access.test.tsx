import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PortfolioDetailPage from '@/app/(dashboard)/portfolios/[id]/page'
import { PortfolioList } from '@/app/(dashboard)/portfolios/components/portfolio-list'
import { CashflowPage } from '@/components/cashflow/cashflow-page'
import { DashboardView } from '@/components/dashboard/dashboard-view'
import { AssetsView } from '@/app/(dashboard)/assets/components/assets-view'
import { HoldingsSection } from '@/app/(dashboard)/assets/[id]/components/holdings-section'
import { PricesView } from '@/components/prices/prices-view'
import { PayoutsWidget } from '@/components/dashboard/widgets/payouts-widget'
import { RunwayWidget } from '@/components/dashboard/widgets/runway-widget'
import { BalanceHeatmap } from '@/components/heatmap/balance-heatmap'
import { AllocationBars } from '@/components/portfolio/allocation-bars'
import { HoldingsTable } from '@/components/portfolio/holdings-table'
import { PortfolioValueHeader } from '@/components/portfolio/portfolio-value-header'
import { useHoldings } from '@/hooks/use-portfolio'
import type { Asset, Portfolio } from '@/lib/api/backend-types'
import { EnterCodeButton } from './enter-code'
import { LostMarks } from './lost-marks'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))
const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => '/assets', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/auth/auth-context', () => ({ useAuth: () => ({ isAdmin: false }) }))

// Invented people, portfolios and figures.
const VIEW = 'PORTFOLIO_ACCESS_LEVEL_VIEW'
const EDIT = 'PORTFOLIO_ACCESS_LEVEL_EDIT'
const base = { userId: 'me', createdAt: '2026-01-01T00:00:00Z', updatedAt: '' }
const main: Portfolio = { ...base, id: 'main', name: 'Main', marks: { inTotal: true, inRunway: true } }
const paper: Portfolio = { ...base, id: 'paper', name: 'Paper', excludedFromTotals: true, marks: {} }
const fund: Portfolio = {
  ...base, id: 'fund', userId: 'ann', name: 'Trip fund', access: VIEW, ownerName: 'Ann Demo', marks: { inRunway: true },
}

let own: Portfolio[]
let shared: Portfolio[]
let answers: Record<string, unknown>
/** Units of the one invented asset, by portfolio; 'own' is what no portfolio is named for. */
let held: Record<string, number>
let sent: { method: string; body: Record<string, unknown> }[]
class Refusal {
  constructor(readonly status: number, readonly body: object) {}
}
const NOT_FOUND = new Refusal(404, { code: 'not_found', message: 'portfolio not found' })
const NO_ROUTE = new Refusal(404, {})
/** What a backend up to 0.38 says to a figure asked for with no portfolio named. */
const NAME_ONE = new Refusal(400, { code: 'invalid_argument', message: 'portfolio_id is required' })
/** The same code about something else. */
const BAD_REQUEST = new Refusal(400, { code: 'invalid_argument', message: 'the request is malformed' })
let onlyByPortfolio: boolean

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  replace.mockReset()
  own = [main, paper]
  shared = [fund]
  held = {}
  onlyByPortfolio = false
  answers = {}
  sent = []
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const method = String(input).split('/').pop()!
    const body = JSON.parse(String(init?.body ?? '{}'))
    sent.push({ method, body })
    const fixed: Record<string, unknown> = {
      ListPortfolios: { portfolios: body.sharedWithMe ? shared : own, ...(body.sharedWithMe ? (answers.lost as object) : {}) },
      GetPortfolio: { ...[...own, ...shared].find((p) => p.id === body.id), marks: undefined },
      ListAccounts: { accounts: [{ id: `acc-${body.portfolioId ?? 'own'}`, name: 'Demo wallet', type: 'ACCOUNT_TYPE_WALLET' }] },
      ListPortfolioAccess: {},
      ListHoldings: { holdings: holdingsFor(body) },
      ListAssets: { assets: [{ id: 'coin', symbol: 'COIN', name: 'Demo coin' }] },
      GetHeatmap: { nodes: [{ id: 'n', label: 'COIN', assetId: 'coin', size: 10, price: 5, colorValue: 1 }], quoteAssetId: 'usd' },
    }
    const given = answers[method]
    const usual = (b: Record<string, unknown>) =>
      method === 'CalculatePortfolioValue'
        ? { totalValueAmount: { main: '10000', paper: '700', fund: '50000' }[b.portfolioId as string], decimals: 2 }
        : (fixed[method] ?? {})
    const one = (b: Record<string, unknown>) =>
      typeof given === 'function' ? (given(b) ?? usual(b)) : method in answers ? given : usual(b)
    const nameless = method === 'CalculatePortfolioValue' && !body.portfolioId
      || method === 'GetIncomeReport' && !body.portfolioId && !body.accountId
    const answer = nameless && onlyByPortfolio ? NAME_ONE
      : nameless && method === 'CalculatePortfolioValue' ? totalOf(one)
      : method === 'GetHeatmap' && body.splitRows && !body.scopeId && !(given instanceof Refusal) ? { nodes: nodesOf(one) }
      : one(body)
    if (answer instanceof Refusal) return new Response(JSON.stringify(answer.body), { status: answer.status })
    return new Response(JSON.stringify(answer))
  })
})

const counted = () => [...own, ...shared].filter((p) => p.marks?.inTotal)

// The total as the backend gives it: the marked portfolios and, under no id, what
// lies in none, which its test names by answering for undefined.
type Value = { totalValueAmount?: string; decimals?: number; coverage?: { pricedCount?: number; unpricedCount?: number; unpriced?: object[]; unpricedTruncated?: boolean } }
function totalOf(one: (b: Record<string, unknown>) => unknown) {
  const parts = [undefined, ...counted().map((p) => p.id)].map((portfolioId) => ({ portfolioId, value: one({ portfolioId }) as Value }))
  const refused = parts.find((p) => p.value instanceof Refusal)
  if (refused) return refused.value
  const sum = (of: (v: Value) => number | undefined) => parts.reduce((n, p) => n + (of(p.value) ?? 0), 0)
  return {
    totalValueAmount: String(sum((v) => Number(v.totalValueAmount ?? 0))), decimals: parts.at(-1)!.value.decimals,
    coverage: {
      pricedCount: sum((v) => v.coverage?.pricedCount), unpricedCount: sum((v) => v.coverage?.unpricedCount),
      unpriced: parts.flatMap((p) => (p.value.coverage?.unpriced ?? []).map((u) => ({ ...u, portfolioId: p.portfolioId }))),
      unpricedTruncated: parts.some((p) => p.value.coverage?.unpricedTruncated),
    },
    portfolios: counted().map((p) => ({ id: p.id, name: p.name })),
  }
}

/** The balance map by portfolio, split into rows, which the prices are taken from. */
const nodesOf = (one: (b: Record<string, unknown>) => unknown) =>
  [undefined, ...counted().map((p) => p.id)].flatMap((scopeId) =>
    ((one({ scopeId }) as { nodes?: object[] }).nodes ?? []).map((n) => ({ ...n, parentId: scopeId ?? 'unassigned' })))

// Own positions without a portfolio named; of the total, the marked ones too.
function holdingsFor(body: Record<string, unknown>) {
  const inTotal = [...own, ...shared].filter((p) => p.marks?.inTotal).map((p) => p.id)
  const from = body.portfolioId ? [String(body.portfolioId)] : body.inMyTotal ? ['own', ...inTotal] : ['own']
  return from.filter((id) => held[id]).map((id) => ({
    id: `h-${id}`, amount: String(held[id]), decimals: 0, assetId: 'coin', accountId: id === 'own' ? 'acc-own' : `acc-${id}`,
    ...(id === 'own' ? {} : { portfolioId: id }),
  }))
}

let client: QueryClient
function show(ui: React.ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}
/** What coming back to the tab does once the list, and only the list, has gone stale. */
const rereadList = () => act(async () => { await client.refetchQueries({ queryKey: ['portfolios', 'shared'] }) })
const showPage = async (id: string) => {
  const params = Object.assign(Promise.resolve({ id }), { status: 'fulfilled', value: { id } })
  await act(async () => show(<PortfolioDetailPage params={params} />))
}
const requests = (method: string) => sent.filter((s) => s.method === method).map((s) => s.body)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const openTab = async (name: string) => userEvent.click(await screen.findByRole('tab', { name }))
async function choose(label: string, option: string) {
  screen.getByRole('combobox', { name: label }).focus()
  await userEvent.keyboard('{Enter}')
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

describe('the list of portfolios', () => {
  it('names the owner and the level of somebody else\'s portfolio and offers no edit on it', async () => {
    show(<PortfolioList />)
    const row = within((await screen.findByText('Trip fund')).closest('tr')!)
    expect(row.getByText('Shared by Ann Demo')).toBeInTheDocument()
    expect(row.getByText('Can view')).toBeInTheDocument()
    expect(row.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(within(screen.getByText('Main').closest('tr')!).getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('still says it is shared when the backend does not name the owner', async () => {
    shared = [{ ...fund, ownerName: undefined }]
    show(<PortfolioList />)
    expect(await screen.findByText('Shared with you')).toBeInTheDocument()
  })

  it('sets one mark and leaves the other alone', async () => {
    show(<PortfolioList />)
    expect(await screen.findByRole('checkbox', { name: 'In my runway: Trip fund' })).toBeChecked()
    await userEvent.click(screen.getByRole('checkbox', { name: 'In my total: Trip fund' }))
    await waitFor(() => expect(requests('SetPortfolioMarks')).toEqual([{ portfolioId: 'fund', inTotal: true }]))
    await userEvent.click(screen.getByRole('checkbox', { name: 'In my runway: Main' }))
    // false has to be named, or nothing changes.
    await waitFor(() => expect(requests('SetPortfolioMarks')[1]).toEqual({ portfolioId: 'main', inRunway: false }))
  })

  it('does not list the caller\'s own portfolios twice on a backend that ignores the question', async () => {
    own = shared = [{ ...main, marks: undefined }, { ...paper, marks: undefined }]
    show(<PortfolioList />)
    expect(await screen.findAllByText('Main')).toHaveLength(1)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByText('not in totals')).toBeInTheDocument()
  })
})

describe('the total', () => {
  it('is over the portfolios the server says count, somebody else\'s included', async () => {
    own = [main, { ...paper, marks: { inTotal: true } }]
    shared = [{ ...fund, marks: { inTotal: true } }]
    show(<PortfolioValueHeader />)
    expect(await screen.findByText('$607')).toBeInTheDocument()
    // Not with the owner's flag: it would leave out what was marked in spite of it.
    expect(requests('ListHoldings')).toEqual([{ pageSize: 500, inMyTotal: true }])
    expect(requests('ListAccounts')).toContainEqual({ pageSize: 500, portfolioId: 'fund' })
  })

  it('and the map are read again once a mark is set', async () => {
    show(
      <>
        <BalanceHeatmap />
        <PortfolioValueHeader />
        <PortfolioList />
      </>
    )
    expect(await screen.findByText('$100')).toBeInTheDocument()
    const maps = () => requests('GetHeatmap').filter((r) => r.scope === 'HEATMAP_SCOPE_BALANCE' && !r.splitRows).length
    await waitFor(() => expect(maps()).toBe(1))
    answers.SetPortfolioMarks = () => { shared = [{ ...fund, marks: { inTotal: true, inRunway: true } }]; return {} }
    await userEvent.click(await screen.findByRole('checkbox', { name: 'In my total: Trip fund' }))
    expect(await screen.findByText('$600')).toBeInTheDocument()
    expect(maps()).toBeGreaterThan(1)
  })

  it('prices what the second of two marks brings in, set while the map is still read after the first', async () => {
    const trip = { ...fund, id: 'trip', name: 'Second fund' }
    shared = [fund, trip]
    held = { main: 20, fund: 10, trip: 10 }
    answers.SetPortfolioMarks = (b: { portfolioId: string }) => {
      shared = shared.map((p) => (p.id === b.portfolioId ? { ...p, marks: { inTotal: true, inRunway: true } } : p))
      return {}
    }
    show(<><PortfolioList /><HoldingsTable /></>)
    const coin = async () => (await screen.findByText('Demo coin')).closest('tr')!
    await waitFor(async () => expect(await coin()).toHaveTextContent('$100'))

    // The map asked for after the first mark knows nothing of the second, and comes late.
    let release = () => {}
    const late = new Promise<void>((r) => (release = r))
    const plain = vi.mocked(fetch).getMockImplementation()!
    let maps = 0
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const answer = await plain(input, init)
      if (String(input).endsWith('/GetHeatmap') && ++maps === 1) await late
      return answer
    })
    await userEvent.click(screen.getByRole('checkbox', { name: 'In my total: Trip fund' }))
    await waitFor(() => expect(maps).toBe(1))
    const reads = requests('ListHoldings').length
    await userEvent.click(screen.getByRole('checkbox', { name: 'In my total: Second fund' }))
    await waitFor(() => expect(requests('ListHoldings').length).toBeGreaterThan(reads))
    await act(async () => release())

    await waitFor(async () => expect(await coin()).toHaveTextContent('40'))
    expect(await coin()).toHaveTextContent('$200')
    expect(await coin()).not.toHaveTextContent('unpriced')
  })

  it.each([
    ['a server error', new Refusal(500, {})],
    ['a refusal of something else', BAD_REQUEST],
  ])('says it failed on %s, and does not go back to adding up portfolios', async (_, refusal) => {
    answers.CalculatePortfolioValue = refusal
    show(<PortfolioValueHeader />)
    expect(await screen.findByText('Failed to load portfolio')).toBeInTheDocument()
    expect(requests('CalculatePortfolioValue')).toEqual([{ quoteAssetId: 'usd' }])
  })

  it('fails with the map of prices, and does not call every position unpriced', async () => {
    held = { main: 20 }
    answers.GetHeatmap = new Refusal(500, {})
    show(<><PortfolioValueHeader /><HoldingsTable /></>)
    expect(await screen.findByText('Failed to load portfolio')).toBeInTheDocument()
    expect(requests('CalculatePortfolioValue')).toHaveLength(1)
    expect(screen.queryByText('COIN')).toBeNull()
    expect(screen.queryByText(/unpriced/i)).toBeNull()
  })

  it('counts, prices and gives a share to what lies in no portfolio', async () => {
    own = []
    shared = []
    held = { own: 20 }
    answers.CalculatePortfolioValue = () => ({ totalValueAmount: '20000', decimals: 2 })
    show(<><AssetsView /><PortfolioValueHeader /></>)
    expect(await screen.findByText('$200', { selector: '.text-3xl' })).toBeInTheDocument()
    const row = within((await screen.findByText('Demo coin')).closest('tr')!)
    // Half of the total on screen, whatever the rows add up to.
    await waitFor(() => expect(row.getByText('50.0%')).toBeInTheDocument())
    expect(row.getByText('$100')).toBeInTheDocument()
  })

  it('is asked for once, however many portfolios there are', async () => {
    own = Array.from({ length: 10 }, (_, i) => ({ ...main, id: `p${i}` }))
    shared = []
    show(<PortfolioValueHeader />)
    await screen.findByText('Total portfolio value')
    expect(requests('CalculatePortfolioValue')).toHaveLength(1)
    expect(requests('GetHeatmap')).toHaveLength(1)
  })

  it('is short of a portfolio whose valuation failed on a backend that values them one by one, and says so', async () => {
    onlyByPortfolio = true
    shared = [{ ...fund, marks: { inTotal: true } }]
    answers.CalculatePortfolioValue = (b: { portfolioId: string }) => (b.portfolioId === 'fund' ? new Refusal(500, {}) : undefined)
    show(<PortfolioValueHeader />)
    expect(await screen.findByText('$100')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Incomplete: the value of “Trip fund” could not be read.')
  })

  it('drops the money of a portfolio at once when it is closed to the reader', async () => {
    shared = [{ ...fund, marks: { inTotal: true } }]
    show(
      <>
        <LostMarks of={['total']} />
        <PortfolioValueHeader />
      </>
    )
    expect(await screen.findByText('$600')).toBeInTheDocument()
    client.setQueryData(['rules', 'fund'], [{ id: 'r' }])

    shared = []
    answers.lost = { lostFromTotal: ['fund'] }
    // The new total is slow: the old one must not stand under the notice meanwhile.
    let release = () => {}
    const slow = new Promise<void>((r) => (release = r))
    const plain = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith('/CalculatePortfolioValue')) await slow
      return plain(input, init)
    })
    await rereadList()
    expect(await screen.findByText(/no longer open to you/)).toBeInTheDocument()
    expect(screen.queryByText('$600')).toBeNull()
    expect(client.getQueryData(['rules', 'fund'])).toBeUndefined()
    release()
    expect(await screen.findByText('$100')).toBeInTheDocument()
  })

  it('and the payouts of its papers go at once too', async () => {
    shared = [{ ...fund, marks: { inTotal: true } }]
    const payouts = (amountIfHeld: string) => ({
      papers: [{ assetId: 'coin', symbol: 'DEMO', readAt: '2026-06-17T05:00:00Z' }],
      payouts: [{ assetId: 'coin', date: '2026-07-10', amountIfHeld, currency: 'RUB' }],
    })
    answers.GetUpcomingPayouts = payouts('600')
    show(
      <>
        <LostMarks of={['total']} />
        <PayoutsWidget title="Upcoming payouts" instance={{ id: 'w', type: 'payouts', params: {}, order: 0, size: 'm' }} />
      </>
    )
    expect(await screen.findAllByText('600.00 RUB')).toHaveLength(2)

    shared = []
    answers.lost = { lostFromTotal: ['fund'] }
    let release = () => {}
    const slow = new Promise<void>((r) => (release = r))
    const plain = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith('/GetUpcomingPayouts')) await slow
      return plain(input, init)
    })
    answers.GetUpcomingPayouts = payouts('100')
    await rereadList()
    expect(await screen.findByText(/no longer open to you/)).toBeInTheDocument()
    expect(screen.queryByText('600.00 RUB')).toBeNull()
    release()
    expect(await screen.findAllByText('100.00 RUB')).toHaveLength(2)
  })

  it('leaves out what is not marked', async () => {
    show(<PortfolioValueHeader />)
    expect(await screen.findByText('$100')).toBeInTheDocument()
    expect(requests('CalculatePortfolioValue')).toEqual([{ quoteAssetId: 'usd' }])
  })

  it('leaves out what is not marked on a backend that values portfolios one by one', async () => {
    onlyByPortfolio = true
    show(<PortfolioValueHeader />)
    expect(await screen.findByText('$100')).toBeInTheDocument()
    expect(requests('CalculatePortfolioValue').map((r) => r.portfolioId)).toEqual([undefined, 'main'])
  })
})

// The same coin in the reader's portfolio, in somebody else's that counts in the
// total, and in an account of the reader's in no portfolio. The backend prices it for
// one owner and finds the market too thin for the other. Invented figures.
describe.each([
  ['a backend that gives the total', false],
  ['one that values portfolios one by one', true],
])('a coin priced for one owner and not for the other, on %s', (_, old) => {
  beforeEach(() => { onlyByPortfolio = old })
  const position = (id: string, assetId: string, amount: number, portfolioId?: string) => ({
    id, assetId, amount: String(amount), decimals: 0, accountId: `acc-${portfolioId ?? 'own'}`, portfolioId,
  })
  const COIN = { id: 'coin', assetId: 'coin', label: 'COIN', size: 1, price: 1, colorValue: 10 }
  const BASE = { id: 'base', assetId: 'base', label: 'BASE', size: 1, price: 1, colorValue: 0 }
  const row = async (name: string) => within((await screen.findByText(name)).closest('tr')!)

  function world({ pricedIn, positions }: { pricedIn: 'main' | 'fund'; positions: ReturnType<typeof position>[] }) {
    shared = [{ ...fund, marks: { inTotal: true } }]
    answers.ListAssets = { assets: [{ id: 'coin', symbol: 'COIN', name: 'Demo coin' }, { id: 'base', symbol: 'BASE', name: 'Demo base' }] }
    answers.ListHoldings = (b: { portfolioId?: string; assetId?: string; inMyTotal?: boolean }) => ({
      holdings: positions.filter((p) =>
        (b.portfolioId ? p.portfolioId === b.portfolioId : b.inMyTotal || p.portfolioId !== 'fund') && (!b.assetId || p.assetId === b.assetId)
      // The reader's name no portfolio themselves: their account does.
      ).map((p) => ({ ...p, portfolioId: p.portfolioId === 'main' ? undefined : p.portfolioId })),
    })
    const wallet = { type: 'ACCOUNT_TYPE_WALLET' }
    answers.ListAccounts = (b: { portfolioId?: string }) => ({
      accounts: b.portfolioId
        ? [{ ...wallet, id: 'acc-fund', name: 'Their wallet' }]
        : [{ ...wallet, id: 'acc-main', name: 'My wallet', portfolioId: 'main' }, { ...wallet, id: 'acc-own', name: 'Loose wallet' }],
    })
    // What lies in no portfolio is the reader's, as main is.
    answers.GetHeatmap = (b: { scopeId?: string }) => ({ nodes: (b.scopeId ?? 'main') === pricedIn ? [COIN, BASE] : [], quoteAssetId: 'usd' })
    answers.CalculatePortfolioValue = (b: { portfolioId?: string }) => {
      const at = positions.filter((p) => p.portfolioId === b.portfolioId)
      return (b.portfolioId ?? 'main') === pricedIn
        ? { totalValueAmount: String(at.reduce((n, p) => n + Number(p.amount), 0)), decimals: 0, coverage: { pricedCount: at.length } }
        : {
            totalValueAmount: '0', decimals: 0,
            coverage: {
              unpricedCount: at.length,
              unpriced: at.map((p) => ({ holdingId: p.id, assetId: p.assetId, reason: 'UNPRICED_REASON_THIN_MARKET' })),
            },
          }
    }
  }
  const partnerThin = () =>
    world({
      pricedIn: 'main',
      positions: [position('mine', 'coin', 1000, 'main'), position('base', 'base', 3000, 'main'), position('theirs', 'coin', 900_000, 'fund')],
    })
  const section = () => show(<HoldingsSection asset={{ id: 'coin', symbol: 'COIN', name: 'Demo coin' } as Asset} />)

  it('values the row, its share and the change by the part that has a price', async () => {
    partnerThin()
    show(<><AssetsView /><PortfolioValueHeader /></>)
    await waitFor(async () => expect((await row('Demo coin')).getByText('$1,000')).toBeInTheDocument())
    const coin = await row('Demo coin')
    expect(coin.getByText('25.0%')).toBeInTheDocument()
    expect(coin.getByText('partly unpriced')).toBeInTheDocument()
    expect((await row('Demo base')).getByText('75.0%')).toBeInTheDocument()
    // 1,000 of the 4,000 was a tenth less a day ago.
    expect(screen.getByText('+2.3% ($91) 24h')).toBeInTheDocument()
  })

  it('names each position by its own answer', async () => {
    partnerThin()
    section()
    await waitFor(async () => expect((await row('My wallet')).getByText('In total')).toBeInTheDocument())
    expect((await row('Their wallet (Ann Demo)')).getByText('Not valued')).toBeInTheDocument()
  })

  it('does not call theirs counted when the capped list leaves it out', async () => {
    partnerThin()
    const given = answers.CalculatePortfolioValue as (b: { portfolioId: string }) => object
    answers.CalculatePortfolioValue = (b: { portfolioId: string }) =>
      b.portfolioId === 'fund' ? { totalValueAmount: '0', decimals: 0, coverage: { unpricedCount: 60, unpricedTruncated: true } } : given(b)
    section()
    await waitFor(async () => expect((await row('My wallet')).getByText('In total')).toBeInTheDocument())
    expect((await row('Their wallet (Ann Demo)')).getByText('Not valued')).toBeInTheDocument()
  })

  it('does not give the reader\'s position the reason of theirs', async () => {
    partnerThin()
    const given = answers.CalculatePortfolioValue as (b: { portfolioId: string }) => object
    answers.GetHeatmap = { nodes: [], quoteAssetId: 'usd' }
    answers.CalculatePortfolioValue = (b: { portfolioId: string }) =>
      b.portfolioId === 'main' ? { totalValueAmount: '0', decimals: 0, coverage: { unpricedCount: 60, unpricedTruncated: true } } : given(b)
    section()
    expect(await screen.findByText(/too thin to sell this position/)).toBeInTheDocument()
    expect(await screen.findByText(/no price source has ever been asked/)).toBeInTheDocument()
  })

  it('does not price the reader\'s position by somebody else\'s portfolio either', async () => {
    world({ pricedIn: 'fund', positions: [position('mine', 'coin', 900_000, 'main'), position('theirs', 'coin', 1000, 'fund')] })
    show(<AssetsView />)
    await waitFor(async () => expect((await row('Demo coin')).getByText('$1,000')).toBeInTheDocument())
  })

  it('prices a position in no portfolio by the reader\'s own, and never by somebody else\'s', async () => {
    const positions = [position('loose', 'coin', 500), position('mine', 'coin', 1000, 'main'), position('theirs', 'coin', 900_000, 'fund')]
    world({ pricedIn: 'main', positions })
    show(<AssetsView />)
    await waitFor(async () => expect((await row('Demo coin')).getByText('$1,500')).toBeInTheDocument())
    cleanup()
    world({ pricedIn: 'fund', positions })
    show(<AssetsView />)
    await waitFor(async () => expect((await row('Demo coin')).getByText('$900,000')).toBeInTheDocument())
  })
})

// Three coins: one that rose, one the backend says did not move, and one whose change
// it does not know: no history, or an exact zero from a backend up to 0.38.0.
describe('a change over 24 hours that is not known', () => {
  const COINS = [
    { id: 'up', assetId: 'up', price: 1, colorValue: 25 },
    { id: 'flat', assetId: 'flat', price: 1, colorValue: 0 },
    { id: 'new', assetId: 'new', price: 1 },
  ]
  const nameOf = (id: string) => `Demo ${id}`
  const changeOf = async (id: string) =>
    within((await screen.findByText(nameOf(id))).closest('tr')!).getAllByRole('cell')
  beforeEach(() => {
    shared = []
    answers.ListAssets = { assets: COINS.map((c) => ({ id: c.id, symbol: c.id, name: nameOf(c.id) })) }
    answers.ListHoldings = (b: { portfolioId?: string }) => ({
      holdings: b.portfolioId === 'paper' ? [] : COINS.map((c, i) => ({
        id: c.id, assetId: c.id, amount: String(500 - 100 * i), decimals: 0, accountId: 'acc-own', portfolioId: 'main',
      })),
    })
    answers.GetHeatmap = (b: { scopeId?: string }) => ({ nodes: b.scopeId === 'main' ? COINS : [], quoteAssetId: 'usd' })
    answers.CalculatePortfolioValue = (b: { portfolioId?: string }) => ({ totalValueAmount: b.portfolioId === 'main' ? '1200' : '0', decimals: 0 })
  })

  it.each([
    ['Assets', AssetsView, 4],
    ['Portfolios', HoldingsTable, 6],
    ['Prices', PricesView, 3],
  ])('is a neutral dash on %s, and a real zero stays +0.0%%', async (_, View, column) => {
    show(<View />)
    await waitFor(async () => expect((await changeOf('up'))[column]).toHaveTextContent('+25.0%'))
    expect((await changeOf('flat'))[column]).toHaveTextContent('+0.0%')
    const unknown = (await changeOf('new'))[column]
    expect(unknown).toHaveTextContent('—')
    expect(unknown).toHaveClass('text-muted-foreground')
    // Its price is known all the same.
    expect((await changeOf('new')).some((cell) => /^\$1\.0/.test(cell.textContent!) || cell.textContent === '$300')).toBe(true)
  })

  it('is a neutral dash on the allocation bars', async () => {
    show(<AllocationBars />)
    const beside = async (id: string) => (await screen.findByText(id)).closest('div')!
    expect(await beside('up')).toHaveTextContent('+25.0%')
    expect(await beside('flat')).toHaveTextContent('+0.0%')
    expect(await beside('new')).toHaveTextContent('—')
    expect(within(await beside('new')).getByText('—')).toHaveClass('text-muted-foreground')
  })

  it('is left out of the change of the total, which says how much it is without', async () => {
    show(<PortfolioValueHeader />)
    // 500 was 400, and 400 did not move; the other 300 of the 1,200 is not known.
    expect(await screen.findByText('+12.5% ($100) 24h')).toBeInTheDocument()
    expect(screen.getByText('without 25.0% of the total, whose change is not known')).toBeInTheDocument()
  })

  // The rest gained 50.8%, the whole 30.67%: the map beside it knows the former value
  // of what fell to zero, the rows do not.
  it.each([
    ['rose', [{ id: 'up', assetId: 'up', price: 3.016, colorValue: 50.8 }]],
    ['stood still', [COINS[1]]],
    ['is not there', []],
  ])('is a dash with a note when an asset fell to zero and the rest %s', async (_, rest) => {
    const zero = { id: 'new', assetId: 'new', price: 0, colorValue: -100 }
    answers.GetHeatmap = (b: { scopeId?: string }) =>
      b.scopeId ? { nodes: b.scopeId === 'main' ? [...rest, zero] : [] }
        : { nodes: COINS, breadth: { pricedCount: 2, weightedChangePct: 30.67 } }
    show(<><BalanceHeatmap /><PortfolioValueHeader /></>)
    expect(await screen.findByText('— 24h')).toHaveClass('text-muted-foreground')
    expect(screen.getByText('without 1 asset whose price fell to zero')).toBeInTheDocument()
    expect(screen.queryByText(/%.*24h/)).toBeNull()
    expect(within(await screen.findByTestId('heatmap-breadth')).getByText('+30.7%')).toBeInTheDocument()
  })

  it.each([['desc', ['up', 'flat', 'new']], ['asc', ['flat', 'up', 'new']]] as const)('comes last when sorted by change, %s', async (direction, order) => {
    const Order = () => <p data-testid="order">{useHoldings('change', direction).data?.map((h) => h.assetId).join(' ')}</p>
    show(<Order />)
    await waitFor(() => expect(screen.getByTestId('order')).toHaveTextContent(order.join(' ')))
  })
})

describe('the sum behind the runway', () => {
  it('is not called the total of portfolios when the two are marked apart', async () => {
    own = [{ ...main, marks: { inTotal: true } }]
    const values: Record<string, number> = { main: 10000, fund: 50000 }
    answers.GetRunway = () => ({
      valueDecimals: 2,
      totalValue: String([...own, ...shared].filter((p) => p.marks?.inRunway).reduce((sum, p) => sum + values[p.id], 0)),
    })
    show(<><PortfolioValueHeader /><RunwayWidget title="Runway" instance={{ id: 'r', type: 'runway', params: {}, order: 0, size: 'm' }} /></>)
    expect(await screen.findByText('$100')).toBeInTheDocument()
    const footer = await screen.findByTestId('runway-footer')
    expect(footer).toHaveTextContent('Not counted, of the $500.00 you keep in your runway:')
    expect(footer).not.toHaveTextContent(/total/)
  })
})

describe('the Prices page', () => {
  const priceOf = async () => within((await screen.findByText('Demo coin')).closest('tr')!)

  it('has the price of what lies in no portfolio', async () => {
    held = { own: 20 }
    answers.GetHeatmap = (b: { scopeId?: string }) => (b.scopeId ? { nodes: [] } : undefined)
    show(<PricesView />)
    await waitFor(async () => expect((await priceOf()).getByText('$5.0000')).toBeInTheDocument())
  })

  it('has the price of what lies in a portfolio kept out of the total, also with the map of the total failed', async () => {
    held = { own: 20 }
    answers.GetHeatmap = (b: { scopeId?: string }) => (b.scopeId === 'paper' ? undefined : b.scopeId ? { nodes: [] } : new Refusal(500, {}))
    show(<PricesView />)
    await waitFor(async () => expect((await priceOf()).getByText('$5.0000')).toBeInTheDocument())
  })
})

describe('the owner\'s settings', () => {
  const section = async () => within(await screen.findByRole('region', { name: 'People with access' }))
  beforeEach(() => {
    answers.ListPortfolioAccess = { guests: [{ userId: 'bob', name: 'Bob Demo', level: VIEW, acceptedAt: '2026-02-01T00:00:00Z' }] }
  })

  it('shows a new code once, with its level and its 48 hours', async () => {
    answers.CreatePortfolioInvitation = { code: 'DEMOCODE', expiresAt: '2026-03-03T10:00:00Z' }
    await showPage('main')
    await openTab('Settings')
    await section()
    await choose('Access the code gives', 'Can edit')
    await click('Create a code')
    expect(await screen.findByText('DEMOCODE')).toBeInTheDocument()
    expect(screen.getByText(/shown once/)).toBeInTheDocument()
    expect(screen.getByText(/within 48 hours/)).toBeInTheDocument()
    expect(requests('CreatePortfolioInvitation')).toEqual([{ portfolioId: 'main', level: EDIT }])
    await click('Done')
    expect(screen.queryByText('DEMOCODE')).toBeNull()
  })

  it('names an open code and withdraws it', async () => {
    answers.ListPortfolioAccess = { invitationExpiresAt: '2026-03-03T10:00:00Z', invitationLevel: VIEW }
    await showPage('main')
    await openTab('Settings')
    expect(await screen.findByText(/A code is open: can view, until/)).toBeInTheDocument()
    await click('Withdraw the code')
    await waitFor(() => expect(requests('WithdrawPortfolioInvitation')).toEqual([{ portfolioId: 'main' }]))
  })

  it('changes a level, and removes a person only after a confirmation', async () => {
    await showPage('main')
    await openTab('Settings')
    await section()
    await choose('Access of Bob Demo', 'Can edit')
    await waitFor(() => expect(requests('SetPortfolioAccessLevel')).toEqual([{ portfolioId: 'main', userId: 'bob', level: EDIT }]))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled())
    await click('Remove')
    expect(requests('RevokePortfolioAccess')).toEqual([])
    await click('Confirm remove')
    await waitFor(() => expect(requests('RevokePortfolioAccess')).toEqual([{ portfolioId: 'main', userId: 'bob' }]))
  })

  it('shows the refusal of a code in the words of the backend', async () => {
    answers.CreatePortfolioInvitation = new Refusal(400, { code: 'failed_precondition', message: 'account Demo wallet is split' })
    await showPage('main')
    await openTab('Settings')
    await section()
    await click('Create a code')
    expect(await screen.findByText('No code was created: account Demo wallet is split')).toBeInTheDocument()
  })

  it('has the two marks instead of the old switch', async () => {
    await showPage('main')
    await openTab('Settings')
    expect(await screen.findByRole('checkbox', { name: 'In my total' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Keep out of/ })).toBeNull()
  })

  it('keeps the old switch and shows no people on a backend without access', async () => {
    own = [{ ...main, marks: undefined }]
    shared = own
    answers.ListPortfolioAccess = NO_ROUTE
    await showPage('main')
    await openTab('Settings')
    expect(await screen.findByRole('checkbox', { name: /Keep out of/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('People with access')).toBeNull())
  })
})

describe('entering a code', () => {
  const preview = { portfolioName: 'Trip fund', ownerName: 'Ann Demo', level: VIEW, adminNotice: 'An administrator sees everything.' }
  const enter = async () => {
    show(<EnterCodeButton />)
    await click('Enter a code')
    await userEvent.type(screen.getByLabelText('Code'), ' demo code ')
    await click('See what it opens')
  }

  it('shows whose portfolio it is and the notice, and opens it only once that is acknowledged', async () => {
    answers.PreviewPortfolioInvitation = preview
    answers.AcceptPortfolioInvitation = { ...fund, marks: undefined }
    await enter()
    expect(await screen.findByText('Ann Demo')).toBeInTheDocument()
    expect(screen.getByText(/^Can view\./)).toBeInTheDocument()
    expect(screen.getByText('An administrator sees everything.')).toBeInTheDocument()
    expect(screen.getByText('The owner of this portfolio will see your full email address.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the portfolio' })).toBeDisabled()
    expect(requests('AcceptPortfolioInvitation')).toEqual([])

    await userEvent.click(screen.getByRole('checkbox', { name: 'I have read this' }))
    await click('Open the portfolio')
    expect(await screen.findByText(/It counts in none of your figures until you say so/)).toBeInTheDocument()
    expect(requests('AcceptPortfolioInvitation')).toEqual([{ code: 'demo code', adminAccessAcknowledged: true }])
    expect(await screen.findByRole('checkbox', { name: 'In my total' })).toBeInTheDocument()
  })

  it.each([
    [new Refusal(404, { code: 'not_found', message: 'x' }), /This code does not work/],
    [new Refusal(429, { code: 'resource_exhausted', message: 'too many wrong codes' }), /too many wrong codes/],
    [NO_ROUTE, /This version of the backend has no access codes/],
  ])('says why a code is refused (%#)', async (answer, words) => {
    answers.PreviewPortfolioInvitation = answer
    await enter()
    expect(await screen.findByRole('alert')).toHaveTextContent(words)
  })

  it('on the dashboard stays through the acceptance, up to the marks', async () => {
    own = shared = []
    answers.PreviewPortfolioInvitation = preview
    answers.AcceptPortfolioInvitation = () => { shared = [{ ...fund, marks: {} }]; return fund }
    show(<DashboardView />)
    const form = within(await screen.findByRole('region', { name: 'Open a shared portfolio' }))
    await userEvent.type(form.getByLabelText('Code'), 'demo')
    await userEvent.click(form.getByRole('button', { name: 'See what it opens' }))
    await userEvent.click(await form.findByRole('checkbox', { name: 'I have read this' }))
    await userEvent.click(form.getByRole('button', { name: 'Open the portfolio' }))
    expect(await screen.findByText(/“Trip fund” is open to you/)).toBeInTheDocument()
    expect(await form.findByRole('checkbox', { name: 'In my total' })).toBeInTheDocument()
    expect(screen.queryByText(/You have no portfolio yet/)).toBeNull()
    await userEvent.click(form.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('region', { name: 'Open a shared portfolio' })).toBeNull()
  })

  it('leaves no code behind once its screen is closed', async () => {
    answers.PreviewPortfolioInvitation = preview
    await enter()
    await screen.findByText('Ann Demo')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(client.getMutationCache().getAll()).toEqual([]))
  })

  it.each([[true], [false]])('is offered on the dashboard only to a person with no portfolio (%s)', async (none) => {
    if (none) own = shared = []
    show(<DashboardView />)
    await waitFor(() => expect(requests('ListPortfolios').length).toBeGreaterThan(1))
    if (none) expect(await screen.findByRole('region', { name: 'Open a shared portfolio' })).toBeInTheDocument()
    else {
      await screen.findAllByText('$100')
      expect(screen.queryByRole('region', { name: 'Open a shared portfolio' })).toBeNull()
    }
  })
})

describe('somebody else\'s portfolio', () => {
  it('gives a viewer nothing to edit', async () => {
    await showPage('fund')
    expect(await screen.findByText('Shared by Ann Demo')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Holdings' })).toBeNull()
    await openTab('Settings')
    expect(await screen.findByRole('checkbox', { name: 'In my runway' })).toBeChecked()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Give up access'])
    expect(requests('ListPortfolioAccess')).toEqual([])
  })

  it('gives an editor the target shares, written under the two fields a guest may name', async () => {
    shared = [{ ...fund, access: EDIT }]
    answers.ListRules = { rules: [{ id: 'r', name: 'Targets', ruleType: 'target_allocation', portfolioId: 'fund', configuration: { targets: { a: 5 } } }] }
    await showPage('fund')
    await openTab('Settings')
    await userEvent.click(await screen.findByRole('button', { name: 'Save targets' }))
    await waitFor(() => expect(requests('UpdateRule')).toHaveLength(1))
    expect(requests('UpdateRule')[0].updateMask).toBe('name,configuration')
    expect(screen.queryByRole('button', { name: /Edit details|Delete portfolio|Create a code/ })).toBeNull()
  })

  it('shows a viewer the budget on the page and in Cash flow, and an editor its form', async () => {
    const budget = { budgetAmount: '2000', budgetCurrencyAssetId: 'coin' }
    shared = [{ ...fund, ...budget }]
    answers.GetAsset = { id: 'coin', symbol: 'COIN' }
    answers.GetSpendingReport = { valueDecimals: 2, value: '50000' }
    const line = '500.00 COIN of 2,000.00 COIN spent, 1,500.00 COIN left'
    await showPage('fund')
    expect(await screen.findByText(line)).toBeInTheDocument()
    await openTab('Settings')
    expect(await screen.findByText('2,000.00 COIN a month')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /budget/ })).toBeNull()
    cleanup()

    show(<CashflowPage />)
    await screen.findByRole('combobox', { name: 'Portfolio' })
    expect(screen.queryByRole('region', { name: 'Budget' })).toBeNull()
    await choose('Portfolio', 'Trip fund · Shared by Ann Demo')
    expect(await screen.findByText(line)).toBeInTheDocument()
    cleanup()

    shared = [{ ...fund, ...budget, access: EDIT }]
    await showPage('fund')
    await openTab('Settings')
    // Removed, it is gone from the page without a reload.
    answers.SetBudget = () => { shared = [{ ...fund, access: EDIT }]; return {} }
    await userEvent.click(await screen.findByRole('button', { name: 'Remove budget' }))
    expect(await screen.findByRole('button', { name: 'Set budget' })).toBeInTheDocument()
    await openTab('Overview')
    expect(screen.queryByRole('region', { name: 'Budget' })).toBeNull()
  })

  it('has no trace of a budget on a backend without them', async () => {
    own = [{ ...main, marks: undefined }]
    shared = []
    await showPage('main')
    expect(screen.queryByRole('region', { name: 'Budget' })).toBeNull()
    await openTab('Settings')
    expect(await screen.findByText('Target allocation')).toBeInTheDocument()
    expect(screen.queryByText('Monthly budget')).toBeNull()
    expect(requests('GetSpendingReport')).toEqual([])
  })

  it('says what happened when the access was withdrawn meanwhile', async () => {
    shared = [{ ...fund, access: EDIT }]
    await showPage('fund')
    await openTab('Settings')
    const save = await screen.findByRole('button', { name: 'Save targets' })
    answers.GetPortfolio = answers.CreateRule = NOT_FOUND
    await userEvent.click(save)
    expect(await screen.findByText(/they may have withdrawn your access/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save targets' })).toBeNull()
  })

  it('checks the page again when a mark is refused', async () => {
    await showPage('fund')
    await openTab('Settings')
    const box = await screen.findByRole('checkbox', { name: 'In my total' })
    answers.GetPortfolio = answers.SetPortfolioMarks = NOT_FOUND
    await userEvent.click(box)
    expect(await screen.findByText(/they may have withdrawn your access/)).toBeInTheDocument()
  })

  it('checks the page again when a reading is refused', async () => {
    let closed = false
    answers.GetHeatmap = () => { closed = true; return NOT_FOUND }
    answers.GetPortfolio = () => (closed ? NOT_FOUND : undefined)
    await showPage('fund')
    expect(await screen.findByText(/they may have withdrawn your access/)).toBeInTheDocument()
  })

  it('is asked for once when it is not there, not over and over', async () => {
    await showPage('fund')
    answers.GetPortfolio = NOT_FOUND
    await act(async () => { await client.resetQueries({ queryKey: ['portfolios', 'fund'] }) })
    expect(await screen.findByText('Portfolio not found.')).toBeInTheDocument()
    const asked = requests('GetPortfolio').length
    await act(() => new Promise((r) => setTimeout(r, 200)))
    expect(requests('GetPortfolio')).toHaveLength(asked)
    expect(screen.getByText('Portfolio not found.')).toBeInTheDocument()
  })

  it('does not call a portfolio missing when the backend failed', async () => {
    answers.GetPortfolio = new Refusal(500, { code: 'internal', message: 'database is down' })
    await showPage('fund')
    expect(await screen.findByText('The portfolio could not be read.')).toBeInTheDocument()
    expect(screen.queryByText('Portfolio not found.')).toBeNull()
  })

  it('is given up after a confirmation', async () => {
    await showPage('fund')
    await openTab('Settings')
    await click('Give up access')
    expect(requests('GiveUpPortfolioAccess')).toEqual([])
    answers.GiveUpPortfolioAccess = () => { shared = []; answers.GetPortfolio = NOT_FOUND; return {} }
    await click('Confirm')
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/portfolios'))
    expect(requests('GiveUpPortfolioAccess')).toEqual([{ portfolioId: 'fund' }])
    // Their own doing: not a word of the owner withdrawing anything.
    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(screen.getByText('You gave up your access to “Trip fund”.')).toBeInTheDocument()
    expect(screen.queryByText(/withdrawn/)).toBeNull()
  })
})

describe('a portfolio that stopped counting', () => {
  it('is said in words until the reader takes the mark off', async () => {
    answers.lost = { lostFromTotal: ['gone'], lostFromRunway: ['gone', 'fund'] }
    show(<LostMarks of={['total', 'runway']} />)
    const items = await screen.findAllByRole('listitem')
    expect(items[0]).toHaveTextContent('A portfolio you counted in your total and your runway is no longer open to you.')
    await waitFor(() => expect(items[1]).toHaveTextContent('“Trip fund” was opened to you anew'))
    await userEvent.click(within(items[0]).getByRole('button'))
    await waitFor(() => expect(requests('SetPortfolioMarks')).toEqual([{ portfolioId: 'gone', inTotal: false, inRunway: false }]))
  })
})

describe('Assets', () => {
  beforeEach(() => {
    Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } })
    held = { own: 1, fund: 7 }
    shared = [{ ...fund, marks: { inTotal: true } }]
  })

  it('lists what counts in the total, other people\'s accounts with their owner', async () => {
    show(<AssetsView />)
    expect(await screen.findByRole('tab', { name: /^Holdings/ })).toBeInTheDocument()
    const row = (await screen.findByText('COIN')).closest('tr')!
    expect(row).toHaveTextContent('8')
    expect(within(row).getByTitle('Demo wallet, Demo wallet (Ann Demo)')).toBeInTheDocument()
  })

  it('leaves out what the reader does not count', async () => {
    shared = [fund]
    show(<AssetsView />)
    const row = (await screen.findByText('COIN')).closest('tr')!
    expect(within(row).getByTitle('Demo wallet')).toBeInTheDocument()
    expect(requests('ListHoldings')).not.toContainEqual(expect.objectContaining({ portfolioId: 'fund' }))
  })

  it('shows them on the card of the asset too, with nothing to change on them', async () => {
    held = { fund: 7 }
    show(<HoldingsSection asset={{ id: 'coin', name: 'Demo coin', symbol: 'COIN', type: 'ASSET_TYPE_CRYPTOCURRENCY' } as Asset} />)
    const row = (await screen.findByText('Demo wallet (Ann Demo)')).closest('tr')!
    expect(within(row).queryByRole('button')).toBeNull()
    expect(screen.queryByText('You hold none of this asset.')).toBeNull()
  })

  it('shows own positions, and says so, when the shared ones cannot be read', async () => {
    held = { own: 1 }
    answers.ListPortfolios = (b: { sharedWithMe?: boolean }) => (b.sharedWithMe ? new Refusal(500, { message: 'down' }) : undefined)
    show(<HoldingsSection asset={{ id: 'coin', name: 'Demo coin', symbol: 'COIN', type: 'ASSET_TYPE_CRYPTOCURRENCY' } as Asset} />)
    expect(await screen.findByText('Not every position could be read: down')).toBeInTheDocument()
    expect(await screen.findByText('Demo wallet')).toBeInTheDocument()
  })

  it('has a price for them on Prices', async () => {
    held = { fund: 7 }
    // Only the shared portfolio knows the price.
    answers.GetHeatmap = (b: { scopeId?: string }) => (b.scopeId === 'fund' ? undefined : { nodes: [] })
    show(<PricesView />)
    expect((await screen.findAllByText(/^\$5(\.0+)?$/)).length).toBeGreaterThan(0)
  })
})

describe('Cash flow', () => {
  it('takes off the runway mark alone', async () => {
    answers.lost = { lostFromTotal: ['gone'], lostFromRunway: ['gone'] }
    show(<CashflowPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Got it' }))
    await waitFor(() => expect(requests('SetPortfolioMarks')).toEqual([{ portfolioId: 'gone', inRunway: false }]))
  })

  it('says that others\' accounts are not the reader\'s to check, when they are in the sum', async () => {
    show(<CashflowPage />)
    expect(await screen.findByText(/shared with you was read is for their owners to see/)).toBeInTheDocument()
  })

  it('says the chosen portfolio is closed in both parts, though it was the only one', async () => {
    own = []
    show(<CashflowPage />)
    await screen.findByText(/No income is on record/)
    await choose('Portfolio', 'Trip fund · Shared by Ann Demo')
    await waitFor(() => expect(requests('GetSpendingReport').at(-1)).toMatchObject({ portfolioId: 'fund' }))
    shared = []
    answers.GetIncomeReport = answers.GetSpendingReport = answers.GetBurn = NOT_FOUND
    await rereadList()
    expect(await screen.findByText(/^Income unavailable: this portfolio is not there or is no longer open/)).toBeInTheDocument()
    expect(await screen.findByText(/^Spending unavailable: this portfolio is not there or is no longer open/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Portfolio' })).toHaveTextContent('No longer open to you')
  })

  it('sums the income of what counts in the runway, and names transfers left out', async () => {
    answers.GetSpendingReport = {
      valueDecimals: 2, value: '1000', rows: [{ month: '2026-01-01T00:00:00Z', categoryName: 'Food', value: '1000' }],
      transfersToOthers: { events: 2, value: '7000', unvaluedEvents: 1, latest: [{ executedAt: '2026-01-05T00:00:00Z', counterparty: 'demo-address', value: '7000' }] },
    }
    show(<CashflowPage />)
    expect(await screen.findByText(/\$70\.00 in 2 transfers to people who share portfolios with you both ways, 1 of them without a price/)).toBeInTheDocument()
    expect(screen.getByText('2026-01-05 $70.00 to demo-address')).toBeInTheDocument()
    await waitFor(() => expect(requests('GetIncomeReport')).toHaveLength(1))
    expect(requests('GetIncomeReport')[0]).not.toHaveProperty('portfolioId')
    expect(requests('GetSpendingReport')[0]).not.toHaveProperty('portfolioId')
  })

  it('shows a refusal of something else, and does not go back to asking by portfolio', async () => {
    answers.GetIncomeReport = BAD_REQUEST
    show(<CashflowPage />)
    expect(await screen.findByText('Income unavailable: the request is malformed')).toBeInTheDocument()
    expect(requests('GetIncomeReport')).toHaveLength(1)
  })

  it('sums the income by portfolio and account on a backend that cannot', async () => {
    onlyByPortfolio = true
    show(<CashflowPage />)
    await screen.findByText(/No income is on record/)
    expect(requests('GetIncomeReport').map((r) => r.portfolioId ?? r.accountId)).toEqual([undefined, 'main', 'fund', 'acc-own'])
  })

  it('asks for the spending of the chosen portfolio, and leaves its health to its owner', async () => {
    show(<CashflowPage />)
    await screen.findByText(/No income is on record/)
    await choose('Portfolio', 'Trip fund · Shared by Ann Demo')
    await waitFor(() => expect(requests('GetSpendingReport').at(-1)).toMatchObject({ portfolioId: 'fund' }))
    expect(await screen.findByText(/is for its owner to see/)).toBeInTheDocument()
    expect(screen.getByText(/Of this portfolio alone/)).toBeInTheDocument()
  })

  it('does not pass all spending for one portfolio\'s on a backend that cannot tell', async () => {
    own = shared = [{ ...main, marks: undefined }]
    show(<CashflowPage />)
    await screen.findByText(/No income is on record/)
    await choose('Portfolio', 'Main')
    await waitFor(() => expect(requests('GetIncomeReport').at(-1)).toMatchObject({ portfolioId: 'main' }))
    expect(requests('GetSpendingReport').every((r) => !('portfolioId' in r))).toBe(true)
    expect(screen.getByText(/spending belongs to no portfolio/)).toBeInTheDocument()
  })
})
