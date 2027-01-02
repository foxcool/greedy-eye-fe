import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { GetYieldAlertsResponse, YieldKind, YieldRate } from '@/lib/api/backend-types'
import type { YieldsData } from '@/lib/yields/view'
import { YieldsPage, YieldsView } from './yields-view'

// Said outright: the dev container's environment names a backend.
vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: true, USE_BACKEND: false }))

beforeAll(() => {
  // The select's list scrolls to the chosen option; jsdom has no layout.
  Element.prototype.scrollIntoView = vi.fn()
})

const pool = (id: string, sizeUsd: string, rate: string, rest: Partial<YieldRate> = {}): YieldRate => ({
  id,
  kind: 'YIELD_KIND_STABLECOIN',
  source: 'defillama',
  name: id,
  currency: 'USD',
  rate,
  readAt: '2026-06-17T09:30:00Z',
  premium: { basis: 'RISK_FREE_BASIS_US_TREASURY_3M', riskFreeRate: '4', points: String(Number(rate) - 4) },
  pool: { chain: 'Ethereum', protocol: 'demo-lend', sizeUsd, baseRate: rate },
  ...rest,
})

const bond = (id: string, rate: string, rest: Partial<YieldRate> = {}): YieldRate => ({
  id,
  kind: 'YIELD_KIND_CORPORATE_BOND',
  source: 'tinvest',
  name: id,
  currency: 'RUB',
  rate,
  observationDate: '2026-06-16',
  ...rest,
})

const ok = (source: string) => ({ source, available: true })
const ALL_OK = ['defillama', 'fred', 'cbr', 'tinvest', 'moex'].map(ok)

const data = (rest: Partial<YieldsData>): YieldsData => ({
  rates: [],
  groups: [],
  sources: ALL_OK,
  minSizeUsd: '50000000',
  pending: [],
  failed: {},
  ...rest,
})

function show(rest: Partial<YieldsData>, alerts: GetYieldAlertsResponse = {}, onMinSizeChange = () => {}) {
  return render(
    <YieldsView data={data(rest)} alerts={{ data: alerts }} minSize="" onMinSizeChange={onMinSizeChange} />
  )
}

const table = (name: string) => screen.getByRole('table', { name })
const names = (el: HTMLElement) =>
  within(el).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].querySelector('p')?.textContent)

async function choose(label: string, option: string | RegExp) {
  screen.getByRole('combobox', { name: label }).focus()
  await userEvent.keyboard('{Enter}')
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

describe('YieldsView', () => {
  it('lists pools by size and the rest by term, never by rate', () => {
    show({
      rates: [
        // Ids run against the order, so that neither order can come from them.
        pool('a-small', '60000000', '12'),
        pool('z-large', '900000000', '3'),
        bond('a-far', '25', { bond: { yieldToDate: '2030-01-01' } }),
        bond('z-near', '15', { bond: { yieldToDate: '2027-01-01' } }),
      ],
    })
    expect(names(table('DeFi stablecoin pools'))).toEqual(['z-large', 'a-small'])
    expect(names(table('Russian corporate bonds'))).toEqual(['z-near', 'a-far'])
  })

  it('keeps currencies in sections of their own', () => {
    show({
      rates: [pool('dollar', '90000000', '5'), pool('euro', '80000000', '3', { currency: 'EUR' }), bond('rouble', '18')],
    })
    const [rub, usd, eur] = ['RUB', 'USD', 'EUR'].map((name) => screen.getByRole('region', { name }))
    expect(within(rub).getByText('rouble')).toBeInTheDocument()
    expect(within(usd).getByText('dollar')).toBeInTheDocument()
    expect(within(usd).queryByText('euro')).toBeNull()
    expect(within(usd).queryByText('rouble')).toBeNull()
    expect(within(eur).getByText('euro')).toBeInTheDocument()
  })

  it('shows the rate in two parts, its premium and its date', () => {
    show({ rates: [pool('p', '90000000', '6.5', { pool: { sizeUsd: '90000000', baseRate: '4', rewardRate: '2.5' } })] })
    const row = within(table('DeFi stablecoin pools'))
    expect(row.getByText('6.50%')).toBeInTheDocument()
    expect(row.getByText('base 4.00%, reward 2.50%')).toBeInTheDocument()
    expect(row.getByText('+2.50 pts')).toBeInTheDocument()
    expect(row.getByText('over 3-month US Treasury (4.00%)')).toBeInTheDocument()
    expect(row.getByText('read 2026-06-17')).toBeInTheDocument()
  })

  it.each([
    ['mostly rewards', pool('p', '90000000', '5', { pool: { mostlyRewards: true } })],
    ['unusually high', pool('p', '90000000', '5', { pool: { unusuallyHigh: true } })],
    ['high premium', bond('b', '25', { bond: { highPremium: true } })],
  ])('marks: %s', (label, rate) => {
    show({ rates: [rate] })
    expect(screen.getAllByText(/^(mostly rewards|unusually high|high premium)$/).map((e) => e.textContent)).toEqual([label])
  })

  it('never colours a rate, a premium or a mark as a market move', () => {
    const { container } = show({
      rates: [pool('p', '90000000', '95', { pool: { unusuallyHigh: true, mostlyRewards: true } })],
    })
    expect(container.innerHTML).not.toMatch(/green|red-|ge-up|ge-down/)
  })

  it('shows the last value of a silent source with its date and a mark', () => {
    show({
      rates: [
        bond('RUONIA', '19', { kind: 'YIELD_KIND_MONEY_MARKET', source: 'cbr' }),
        bond('fresh', '18'),
      ],
      sources: [ok('tinvest'), { ...ok('cbr'), refreshFailed: true, readAt: '2026-06-17T01:00:00Z' }],
    })
    const old = within(table('Russian money market'))
    expect(old.getByText('19.00%')).toBeInTheDocument()
    expect(old.getByText('as of 2026-06-16')).toBeInTheDocument()
    expect(old.getByText('last known')).toBeInTheDocument()
    expect(within(table('Russian corporate bonds')).queryByText('last known')).toBeNull()
    expect(screen.getByText(/^Bank of Russia did not answer.*read 2026-06-17/)).toBeInTheDocument()
  })

  it('names what was not read in full, without calling the rates old', () => {
    const unreadKinds: YieldKind[] = ['YIELD_KIND_LIQUID_STAKING']
    const stable = { rates: [pool('p', '90000000', '5')] }
    const { unmount } = show({ ...stable, sources: [{ ...ok('defillama'), unreadKinds }] })
    const notes = () => within(screen.getByRole('list', { name: /did not answer in full/ })).getAllByRole('listitem').map((li) => li.textContent)
    const part = 'DefiLlama was not read in full. Liquid staking: only pools recorded here in the last seven days are listed.'
    expect(notes()).toEqual([part])
    expect(screen.queryByText('last known')).toBeNull()
    unmount()

    // Both at once: each keeps its meaning.
    show({ ...stable, sources: [{ ...ok('defillama'), unreadKinds, refreshFailed: true }] })
    expect(notes()).toEqual(['DefiLlama did not answer: its last known values are shown, and some may be missing.', part])
    expect(within(table('DeFi stablecoin pools')).getByText('last known')).toBeInTheDocument()
  })

  it('tells a source still being read from one that failed', () => {
    show({
      sources: [
        { source: 'fred', available: false, unavailableReason: 'not read yet', unreadKinds: ['YIELD_KIND_US_TREASURY'] },
        { source: 'cbr', available: false, unavailableReason: 'status 503' },
      ],
    })
    expect(screen.getByText('FRED is still being read: nothing of it is shown yet.')).toBeInTheDocument()
    expect(screen.getByText('Still being read: FRED')).toBeInTheDocument()
    expect(screen.getByText('Unavailable. Bank of Russia: status 503')).toBeInTheDocument()
  })

  it('offers to ask again only for what it has stopped asking for', async () => {
    const fred = { source: 'fred', unreadKinds: ['YIELD_KIND_US_TREASURY'] as YieldKind[] }
    const { unmount } = show({ sources: [fred] })
    expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull()
    unmount()
    const askAgain = vi.fn()
    show({ sources: [{ ...fred, givenUp: true }], askAgain })
    expect(screen.queryByText(/still being read/i)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Ask again' }))
    expect(askAgain).toHaveBeenCalledOnce()
  })

  it('says a value is not stated rather than printing a zero', () => {
    show({ rates: [pool('p', '0', '5', { rate: undefined, premium: undefined, pool: {} })] })
    const row = within(table('DeFi stablecoin pools'))
    expect(row.getByText('not stated')).toBeInTheDocument()
    expect(row.getByText('base not stated, reward not stated')).toBeInTheDocument()
    expect(row.getByText('size not stated')).toBeInTheDocument()
    expect(row.queryByText(/\b0(\.0+)?%|\$0/)).toBeNull()
  })

  it('marks a pool the source no longer lists', () => {
    show({ rates: [pool('gone', '90000000', '5', { notFound: true })] })
    expect(screen.getByText('no longer listed')).toBeInTheDocument()
  })

  it('gives the reason of an absent premium and says the bond was not checked', () => {
    show({ rates: [bond('b', '18', { bond: { maturityDate: '2029-02-14', termsUnconfirmed: true } })] })
    const row = within(table('Russian corporate bonds'))
    expect(row.getByText("No premium: the exchange has not confirmed the bond's terms")).toBeInTheDocument()
    expect(row.getByText('not checked for a high premium')).toBeInTheDocument()
    expect(row.getByText('the day the yield runs to is not confirmed')).toBeInTheDocument()
    expect(row.queryByText(/ pts$/)).toBeNull()
  })

  it('shows a bond with an offer together with the offer date', () => {
    show({
      rates: [bond('b', '18', { bond: { yieldToDate: '2027-09-20', offerDate: '2027-09-20', maturityDate: '2032-03-10' } })],
    })
    const row = within(table('Russian corporate bonds'))
    expect(row.getByText('yield to the offer on 2027-09-20')).toBeInTheDocument()
    expect(row.getByText('matures 2032-03-10')).toBeInTheDocument()
  })

  it('names why a source is unavailable and keeps the rest', () => {
    show({
      rates: [pool('p', '90000000', '5')],
      sources: [ok('defillama'), { source: 'fred', unavailableReason: 'no FRED API key' }],
    })
    const usd = within(screen.getByRole('region', { name: 'USD' }))
    expect(usd.getByText('Unavailable: FRED: no FRED API key')).toBeInTheDocument()
    expect(usd.getByText('p')).toBeInTheDocument()
  })

  it('says a kind is empty when its source answered with nothing', () => {
    show({})
    expect(screen.getAllByText('No pools of $50M or more are listed')).toHaveLength(2)
    expect(screen.getAllByText('None listed')).toHaveLength(4)
    expect(screen.queryByText(/Unavailable/)).toBeNull()
  })

  it('filters by kind, chain and protocol, and says when nothing is left', async () => {
    show({
      rates: [
        pool('a', '90000000', '5'),
        pool('b', '80000000', '5', { pool: { chain: 'Solana', protocol: 'other', sizeUsd: '80000000' } }),
        bond('c', '18'),
      ],
    })
    await choose('Chain', 'Solana')
    expect(names(table('DeFi stablecoin pools'))).toEqual(['b'])
    expect(screen.queryByText('c')).toBeNull()
    expect(screen.queryByText('None listed')).toBeNull()

    await choose('Protocol', 'demo-lend')
    expect(screen.queryByRole('table')).toBeNull()

    await choose('Chain', 'Any chain')
    expect(names(table('DeFi stablecoin pools'))).toEqual(['a'])

    await choose('Protocol', 'Any protocol')
    await choose('Kind', 'Russian corporate bonds')
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(screen.getByText('c')).toBeInTheDocument()

    await choose('Chain', 'Solana')
    expect(screen.getByText('Nothing matches these filters.')).toBeInTheDocument()
  })

  it('asks for another pool size rather than hiding rows itself', async () => {
    const onMinSizeChange = vi.fn()
    show({ rates: [pool('p', '60000000', '5')] }, {}, onMinSizeChange)
    await choose('Pool size', 'Pools from $100M')
    expect(onMinSizeChange).toHaveBeenCalledWith('100000000')
  })
})

const ALERTS: GetYieldAlertsResponse = {
  checkedOn: '2026-06-17',
  alerts: [
    {
      id: 'x',
      kind: 'YIELD_ALERT_KIND_RATE_JUMP',
      poolId: 'p',
      name: 'p',
      startedOn: '2026-06-14',
      lastCheckedOn: '2026-06-17',
      measure: { rate: { baseRate: '9.1', meanRate: '5.2', points: '3.9' } },
    },
    {
      id: 'over',
      kind: 'YIELD_ALERT_KIND_OUTFLOW',
      poolId: 'p',
      name: 'p',
      startedOn: '2026-05-01',
      endedOn: '2026-05-09',
      measure: { outflow: { change1dPercent: '-14', measured: 'OUTFLOW_MEASURE_SIZE' } },
      endedBecause: 'YIELD_ALERT_END_MEASURE_CHANGED',
    },
  ],
  checks: [
    { poolId: 'p', kind: 'YIELD_ALERT_KIND_RATE_JUMP', state: 'YIELD_ALERT_STATE_OVER_LIMIT' },
    {
      poolId: 'p',
      kind: 'YIELD_ALERT_KIND_OUTFLOW',
      state: 'YIELD_ALERT_STATE_NOT_ENOUGH_DATA',
      reason: 'fewer than 7 days on record',
    },
  ],
}

describe('pool events', () => {
  const FIGURES = 'Base rate 9.10% against a 30-day mean of 5.20% (+3.90 pts).'

  it('shows an open event beside its pool, with what is not known yet', () => {
    show({ rates: [pool('p', '90000000', '9.1')] }, ALERTS)
    const row = within(table('DeFi stablecoin pools'))
    expect(row.getByText('Rate jump since 2026-06-14')).toBeInTheDocument()
    expect(row.getByText(FIGURES)).toBeInTheDocument()
    expect(row.getByText('Size: not enough data yet (fewer than 7 days on record)')).toBeInTheDocument()
    expect(row.queryByText(/2026-05-01/)).toBeNull()
  })

  it('folds events that are over into a list of their own, with why they ended', () => {
    show({ rates: [pool('p', '90000000', '9.1')] }, ALERTS)
    const list = screen.getByText('Ended, raised in the last 30 days: 1').closest('details')!
    expect(list).not.toHaveAttribute('open')
    expect(within(list).getByText('p: Available size fell from 2026-05-01 to 2026-05-09')).toBeInTheDocument()
    expect(within(list).getByText(/^Ended: the pool is now measured by something else/)).toBeInTheDocument()
    expect(within(list).queryByText(/Rate jump/)).toBeNull()
  })

  it('has no such list when nothing ended', () => {
    show({ rates: [pool('p', '90000000', '9.1')] }, { ...ALERTS, alerts: [ALERTS.alerts![0]] })
    expect(screen.queryByText(/^Ended/)).toBeNull()
  })

  it('still shows an open event whose pool is not in the list', () => {
    show({ rates: [pool('other', '90000000', '5')] }, ALERTS)
    expect(screen.getByText(/^p: Rate jump since 2026-06-14/)).toBeInTheDocument()
  })

  it('keeps the rates when the events cannot be read, and does not call it calm', () => {
    render(
      <YieldsView data={data({ rates: [pool('p', '90000000', '5')] })} alerts={{ error: 'HTTP 503' }} minSize="" onMinSizeChange={() => {}} />
    )
    expect(screen.getByText('Events unavailable: HTTP 503')).toBeInTheDocument()
    expect(screen.getByText('events unavailable')).toBeInTheDocument()
    expect(screen.getByText('p')).toBeInTheDocument()
  })
})

it('renders the page from demo data and refetches pools by size', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <YieldsPage />
    </QueryClientProvider>
  )
  // The first tab answers for the reader's own coins; the market is one key away.
  const mine = await screen.findByRole('table', { name: 'Yields for my assets' })
  expect(within(mine).getByText('USDT')).toBeInTheDocument()
  screen.getByRole('tab', { name: 'For my assets' }).focus()
  await userEvent.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: 'Market' })).toHaveFocus()
  await screen.findByRole('table', { name: 'Russian corporate bonds' })
  for (const region of ['RUB', 'USD', 'EUR', 'Paid in the staked coin']) {
    expect(screen.getByRole('region', { name: region })).toBeInTheDocument()
  }
  await choose('Pool size', 'Pools from $1B')
  expect(await screen.findByText('dETH')).toBeInTheDocument()
  expect(names(table('DeFi stablecoin pools'))).toEqual(['USDC'])
  expect(fetch).not.toHaveBeenCalled()
})
