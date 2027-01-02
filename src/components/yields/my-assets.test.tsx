import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { Asset, GetHeatmapResponse, GetYieldAlertsResponse, HeatmapNode, YieldAsset, YieldRate } from '@/lib/api/backend-types'
import { YieldsCard } from '@/components/dashboard/widgets/yields-widget'
import type { YieldsData } from '@/lib/yields/view'
import { MyAssets } from './my-assets'

const pool = (id: string, assetId: string | undefined, millions: number, rate?: string, rest: Partial<YieldRate> = {}): YieldRate => ({
  id,
  kind: 'YIELD_KIND_STABLECOIN',
  source: 'defillama',
  name: 'USDT',
  rate,
  pool: { chain: 'Ethereum', protocol: id, sizeUsd: String(millions * 1e6), assetId },
  ...rest,
})
const treasury: YieldRate = {
  id: 'DGS3MO', kind: 'YIELD_KIND_US_TREASURY', source: 'fred', rate: '4.45',
  premium: { basis: 'RISK_FREE_BASIS_US_TREASURY_3M', riskFreeRate: '4.45', points: '0' },
}
const plain = (assetId: string): YieldAsset => ({ assetId, kind: 'YIELD_ASSET_KIND_PLAIN' })
const bearing = (assetId: string, ...poolIds: string[]): YieldAsset => ({ assetId, kind: 'YIELD_ASSET_KIND_YIELD_BEARING', poolIds })

const leaf = (assetId: string, size: number, rest: Partial<HeatmapNode> = {}): HeatmapNode => ({
  id: assetId, assetId, label: assetId.toUpperCase(), size, byLiquidity: [{ liquidity: 'liquid', size }], ...rest,
})
const mapOf = (...nodes: HeatmapNode[]): { data: GetHeatmapResponse; isLoading: boolean; error: null } => ({
  data: { quoteAssetId: 'usd', nodes }, isLoading: false, error: null,
})
const data = (rates: YieldRate[], assets: YieldAsset[] | undefined, rest: Partial<YieldsData> = {}): YieldsData => ({
  rates: [treasury, ...rates], groups: [], sources: [{ source: 'defillama', available: true }],
  assetMatches: assets && { assets }, minSizeUsd: '50000000', pending: [], failed: {}, ...rest,
})

const rows = () =>
  within(screen.getByRole('table', { name: 'Yields for my assets' })).getAllByRole('row').slice(1)
    .map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
const now = () => rows().map((r) => r[2]?.replaceAll('Now ', ''))

describe('MyAssets', () => {
  it('orders assets by amount and pools by size, at most three', () => {
    render(<MyAssets map={mapOf(leaf('dai', 100), leaf('usdt', 300))} data={data(
      [pool('small', 'usdt', 60, '30'), pool('b', 'usdt', 500, '3'), pool('a', 'usdt', 900, '4'), pool('c', 'usdt', 90, '5'), pool('d', 'dai', 70, '2')],
      [plain('usdt'), plain('dai')],
    )} />)
    expect(rows().map((r) => [r[0], r[1]])).toEqual([['USDT', 'You hold $300'], ['DAI', 'You hold $100']])
    expect(within(screen.getAllByRole('list')[0]).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'a · Ethereum · $900M 4.00%', 'b · Ethereum · $500M 3.00%', 'c · Ethereum · $90M 5.00%',
    ])
    expect(screen.getByText('4.45%')).toBeInTheDocument()
  })

  it('says that pools are missing when their source was not read in full, on the page and in the widget', () => {
    const props = {
      map: mapOf(leaf('eth', 300)),
      data: data([], [plain('eth')], { sources: [{ source: 'defillama', available: true, unreadKinds: ['YIELD_KIND_LIQUID_STAKING'] }] }),
    }
    const note = /^DefiLlama was not read in full. Liquid staking/
    const { unmount } = render(<MyAssets {...props} />)
    expect(screen.getByText(note)).toBeInTheDocument()
    unmount()
    render(<YieldsCard title="Yields" {...props} alerts={{ data: {} }} />)
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(screen.queryByText(/could not be refreshed/)).toBeNull()
  })

  it('offers to ask again for the risk-free rate, and not for another source under it', () => {
    const askAgain = vi.fn()
    const props = (...sources: YieldsData['sources']) => ({
      map: mapOf(leaf('usdt', 300)),
      data: { ...data([], [plain('usdt')], { sources, askAgain }), rates: [] },
    })
    const tinvest = { source: 'tinvest', unreadKinds: ['YIELD_KIND_OFZ' as const], givenUp: true }
    const { rerender } = render(<MyAssets {...props({ source: 'fred', unavailableReason: 'status 503' }, tinvest)} />)
    expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull()

    rerender(<MyAssets {...props({ source: 'fred', unreadKinds: ['YIELD_KIND_US_TREASURY'], givenUp: true })} />)
    expect(screen.getByText(/did not answer in time: FRED/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }))
    expect(askAgain).toHaveBeenCalledOnce()
  })

  it('matches nothing to a counterfeit with the ticker of a real coin', () => {
    render(<MyAssets map={mapOf(leaf('fake', 900, { label: 'USDT' }))} data={data([pool('p', 'usdt', 900, '4')], [plain('usdt')])} />)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText(/^No pool matched to: USDT\. There may be none of \$50M or more, or it could not be tied to the coin\.$/)).toBeInTheDocument()
  })

  it('calls idle only what can be spent and is known to pay nothing', () => {
    const at = (liquidity?: string): Partial<HeatmapNode> => ({ byLiquidity: [{ liquidity, size: 10 }] })
    const ids = ['liquid', 'staked', 'unbonding', 'locked', 'vesting', 'unsaid']
    render(<MyAssets
      map={mapOf(...ids.map((id, i) => leaf(id, 10 - i, at(id === 'unsaid' ? undefined : id))), leaf('odd', 1), leaf('old', 0.9, { byLiquidity: undefined }))}
      data={data([...ids, 'odd', 'old'].map((id) => pool(id, id, 100, '3')), [...ids, 'old'].map(plain).concat({ assetId: 'odd' }))}
    />)
    expect(now()).toEqual(['idle', 'staked, rate not known', 'unbonding', 'locked', 'vesting', 'not known', 'not known', 'not known'])
  })

  it('names each part of an asset held in several states', () => {
    render(<MyAssets data={data([pool('p', 'eth', 900, '2')], [plain('eth')])} map={mapOf(leaf('eth', 1000, {
      byLiquidity: [{ liquidity: 'staked', size: 300 }, { liquidity: 'liquid', size: 699.9 }, { liquidity: 'locked', size: 0.1 }],
    }))} />)
    expect(now()).toEqual(['$700 idle$300 staked, rate not known'])
  })

  it('shows what a yield-bearing asset already earns, and its mark without the colour of a gain', () => {
    const high = pool('ton', 'toncoin', 115, '11.84', { name: 'TSTON' })
    high.pool!.unusuallyHigh = true
    const { container } = render(<MyAssets data={data([high], [bearing('tston', 'ton'), bearing('lost')])} map={mapOf(leaf('tston', 170), leaf('lost', 20))} />)
    expect(now()).toEqual(['earns 11.84%', 'earns, rate not known'])
    expect(rows()[0][3]).toContain('unusually high')
    expect(rows()[1][3]).toBe('No pool matched')
    expect(container.innerHTML).not.toMatch(/green|red-|ge-up|ge-down/)
  })

  it('does not let a linked staked coin make the coin itself earn', () => {
    render(<MyAssets data={data([pool('lido', 'eth', 900, '2.3')], [plain('eth'), bearing('steth', 'lido')])} map={mapOf(
      leaf('eth', 100, { members: [{ assetId: 'eth', size: 60 }, { assetId: 'steth', size: 40 }] })
    )} />)
    expect(now()).toEqual(['$60 idle$40 earns 2.30%'])
  })

  it('does not say there is no pool when some could not be tied to a coin', () => {
    render(<MyAssets map={mapOf(leaf('usds', 900), leaf('usdt', 10))} data={data(
      [pool('sky', undefined, 3366, '3.8', { name: 'USDS' }), pool('p', 'usdt', 900, '4')], [plain('usdt')])} />)
    expect(screen.getByText(/^No pool matched to: USDS\./)).toHaveTextContent(
      'or it could not be tied to the coin: 1 of the 2 listed pools is tied to no asset.')
    expect(document.body.textContent).not.toMatch(/no large pool/i)
  })

  it('names coins only, and nothing before it knows which are', () => {
    const asset = (id: string, type: string) => ({ id, name: id, type, tags: [], createdAt: '', updatedAt: '' }) as Asset
    const props = { map: mapOf(leaf('gazp', 30), leaf('usd', 20), leaf('xmr', 10), leaf('lost', 5)), data: data([], []) }
    const { rerender } = render(<MyAssets {...props} catalogue={{ isLoading: true }} />)
    expect(screen.queryByText(/No pool matched/)).toBeNull()
    rerender(<MyAssets {...props} catalogue={{ isLoading: false, data: [
      asset('gazp', 'ASSET_TYPE_STOCK'), asset('usd', 'ASSET_TYPE_FOREX'), asset('xmr', 'ASSET_TYPE_CRYPTOCURRENCY'),
    ] }} />)
    expect(screen.getByText(/^No pool matched to: XMR, LOST\./)).toBeInTheDocument()
  })

  it('does not call a linked row idle because the coin it is linked to is plain', () => {
    const linked = (byLiquidity: HeatmapNode['byLiquidity']) => mapOf(
      leaf('usdc', 100, { members: [{ assetId: 'usdc', size: 60 }, { assetId: 'receipt', size: 40 }], byLiquidity }))
    const d = data([pool('p', 'usdc', 900, '4')], [plain('usdc')])
    const { rerender } = render(<MyAssets data={d} map={linked([{ liquidity: 'liquid', size: 100 }])} />)
    expect(now()).toEqual(['$60 idle$40 not known'])
    // Which row is the liquid one is not known then.
    rerender(<MyAssets data={d} map={linked([{ liquidity: 'liquid', size: 70 }, { liquidity: 'locked', size: 30 }])} />)
    expect(now()).toEqual(['$70 not known$30 locked'])
    // Only the receipt is held.
    rerender(<MyAssets data={d} map={mapOf(leaf('usdc', 40, { members: [{ assetId: 'receipt', size: 40 }] }))} />)
    expect(now()).toEqual(['not known'])
  })

  it('does not give the rate of a pool that is gone as what an asset earns', () => {
    render(<MyAssets map={mapOf(leaf('tston', 170))} data={data([pool('ton', 'toncoin', 115, '11.84', { notFound: true })], [bearing('tston', 'ton')])} />)
    expect(now()).toEqual(['earns, rate not known'])
    expect(screen.queryByText(/11\.84/)).toBeNull()
  })

  it('names the assets without a pool in one line and counts what has no price', () => {
    const map = mapOf(...Array.from({ length: 10 }, (_, i) => leaf(`c${i}`, 100 - i)))
    map.data.coverage = { unpricedCount: 1 }
    render(<MyAssets map={map} data={data([], [])} />)
    expect(screen.getByText(/^No pool matched to: C0, C1, C2, C3, C4, C5, C6, C7 and 2 more\./)).toBeInTheDocument()
    expect(screen.getByText('1 position has no price and is not shown here.')).toBeInTheDocument()
  })

  it('says the source is unavailable instead of finding no pools', () => {
    render(<MyAssets map={mapOf(leaf('usdt', 1))} data={data([], [], { sources: [{ source: 'defillama', available: false, unavailableReason: 'could not be read' }] })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Pools: unavailable: DefiLlama: could not be read')
    expect(screen.queryByText(/No pool matched/)).toBeNull()
  })

  it('tells a backend that does not match from one that found nothing', () => {
    render(<MyAssets map={mapOf(leaf('usdt', 1))} data={data([pool('p', undefined, 900, '4')], undefined)} />)
    expect(screen.getByRole('status')).toHaveTextContent(/^This backend version does not say which coin a pool takes/)
  })
})

describe('a closed position', () => {
  const eth = pool('lido', 'eth', 900, '2.3')
  const known = [plain('eth'), bearing('steth', 'lido')]

  it('does not hide that the rest is idle', () => {
    const d = data([eth], known)
    // The zeros the server sends: a state without money, a row without money.
    const map = mapOf(leaf('eth', 3000, {
      members: [{ assetId: 'eth', size: 2000 }, { assetId: 'steth', size: 1000 }, { assetId: 'old', size: 0 }],
      byLiquidity: [{ liquidity: 'liquid', size: 3000 }, { liquidity: 'staked' }],
    }))
    render(<MyAssets data={d} map={map} />)
    expect(now()).toEqual(['$2,000 idle$1,000 earns 2.30%'])
  })

  it('does not make the coin one that earns', () => {
    render(<MyAssets data={data([eth], known)} map={mapOf(leaf('eth', 2000, {
      members: [{ assetId: 'eth', size: 2000 }, { assetId: 'steth' }],
    }))} />)
    expect(now()).toEqual(['idle'])
  })

  it.each([
    ['the coin', mapOf(leaf('eth', 0), leaf('dai', 5)), false],
    ['a row of it', mapOf(leaf('eth', 5, { members: [{ assetId: 'other', size: 5 }, { assetId: 'steth' }] })), false],
    ['neither', mapOf(leaf('eth', 5)), true],
  ])('is not what a pool event is about: %s', (_, map, named) => {
    // An event of a pool of another coin whose token was held.
    const d = data([pool('lido', named ? 'eth' : 'elsewhere', 900, '2.3'), pool('own', 'eth', 900, '2')], known)
    const gone = data([eth], known)
    const alerts = { data: { checkedOn: '2026-06-17', alerts: [{ id: '1', poolId: 'lido', name: 'STETH' }] } }
    render(<YieldsCard title="Yields" data={map.data.nodes![0].size === 0 ? gone : d} alerts={alerts} map={map} />)
    expect(screen.queryByText(/About your ETH/) !== null).toBe(named)
  })
})

describe('what was read earlier', () => {
  const map = { ...mapOf(leaf('usdt', 300)), error: new Error('HTTP 503') }
  const old = data([pool('p', 'usdt', 900, '4')], [plain('usdt')], {
    failed: { YIELD_KIND_STABLECOIN: 'HTTP 502', YIELD_KIND_US_TREASURY: 'HTTP 504' },
    sources: [{ source: 'defillama', available: true, refreshFailed: true, readAt: '2026-06-17T01:00:00Z' }, { source: 'cbr', available: true, refreshFailed: true }],
  })
  const NOTES = [
    'Could not refresh the pools: HTTP 502. What is shown was read earlier.',
    'DefiLlama did not answer: its last known values are shown, read 2026-06-17, and some may be missing.',
    'Could not refresh the risk-free rate: HTTP 504. What is shown was read earlier.',
    'Could not refresh the amounts: HTTP 503. What is shown was read earlier.',
  ]
  const notes = () => within(screen.getByRole('list', { name: 'Not current' })).getAllByRole('listitem').map((li) => li.textContent)

  it('is said on the tab', () => {
    render(<MyAssets data={old} map={map} />)
    expect(notes()).toEqual(NOTES)
    expect(rows()).toHaveLength(1)
  })

  it.each([
    ['all of it', old, map, 'pools, risk-free rate, amounts'],
    ['only what the server could not refresh', { ...old, failed: {} }, mapOf(leaf('usdt', 300)), 'pools'],
  ])('is said in the widget in one line: %s', (_, d, m, what) => {
    render(<YieldsCard title="Yields" data={d} alerts={{}} map={m} />)
    expect(notes()).toEqual([`Read earlier, could not be refreshed: ${what}.`])
    expect(screen.getByText('4.0%')).toBeInTheDocument()
  })

  it('is not said of what is current', () => {
    render(<MyAssets data={data([pool('p', 'usdt', 900, '4')], [plain('usdt')])} map={mapOf(leaf('usdt', 300))} />)
    expect(screen.queryByRole('list', { name: 'Not current' })).toBeNull()
  })
})

describe('YieldsCard', () => {
  const alerts: GetYieldAlertsResponse = {
    checkedOn: '2026-06-17',
    alerts: ['one', 'two', 'three'].map((id) => ({ id, poolId: id, name: id, kind: 'YIELD_ALERT_KIND_RATE_JUMP' })),
  }
  const card = (d: YieldsData, a: GetYieldAlertsResponse = alerts) =>
    render(<YieldsCard title="Yields" data={d} alerts={{ data: a }} map={mapOf(leaf('a', 40), leaf('b', 30), leaf('none', 25), leaf('c', 20), leaf('d', 10))} />)
  const rates = [pool('p1', 'a', 900, '4.72'), pool('p2', 'a', 500, '3.11'), pool('p3', 'b', 900, '4.85'), pool('p4', 'c', 900), pool('p5', 'd', 900, '9')]
  const assets = ['a', 'b', 'c', 'd'].map(plain)

  it('shows the three largest coins that have a pool, with the spread of rates', () => {
    card(data(rates, assets))
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'A $40 idle 3.1–4.7%', 'B $30 idle 4.9%', 'C $20 idle rate not stated',
    ])
    expect(screen.getByText('risk-free 4.45%')).toBeInTheDocument()
  })

  it('counts the open events and says whether they are about the reader’s coins', () => {
    const { unmount } = card(data([...rates, pool('one', 'elsewhere', 60, '4')], assets))
    expect(screen.getByText('3 open pool events').parentElement).toHaveTextContent(
      '3 open pool events: one, two and 1 more. None found to be about your coins.')
    unmount()
    card(data([...rates, pool('two', 'b', 60, '4')], assets))
    expect(screen.getByText(/About your B\./)).toBeInTheDocument()
  })

  it('marks a spread with an unusually high rate in it as a risk', () => {
    const high = pool('p', 'a', 900, '40')
    high.pool!.unusuallyHigh = true
    card(data([high], assets))
    expect(screen.getByText('unusually high')).toBeInTheDocument()
  })

  it('does not call it calm before the first check', () => {
    card(data(rates, assets), {})
    expect(screen.getByText('Pool events: not checked yet')).toBeInTheDocument()
  })
})
