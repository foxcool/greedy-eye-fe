import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { YieldsPage } from '@/components/yields/yields-view'
import type { YieldSource } from '@/lib/api/backend-types'
import { useYieldRates } from './use-yields'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))

// Backend v0.36.0 as it answers over HTTP: it knows pools only, reads a kind it
// does not know as "every kind", and has no route for the events.
it('shows the pools once and names what is missing on a backend without bonds and events', async () => {
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).endsWith('/GetYieldAlerts')) return new Response('404 page not found', { status: 404 })
    return new Response(JSON.stringify({
      rates: [{
        id: 'p', kind: 'YIELD_KIND_STABLECOIN', source: 'defillama', name: 'USDC', currency: 'USD', rate: '4.5',
        readAt: '2026-06-17T09:30:00Z', pool: { chain: 'Ethereum', protocol: 'demo-lend', sizeUsd: '90000000' },
      }],
      groups: [{ kind: 'YIELD_KIND_STABLECOIN', count: 1, medianRate: '4.5' }],
      sources: [{ source: 'defillama', available: true, readAt: '2026-06-17T09:30:00Z' }],
      minSizeUsd: '50000000',
    }))
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <YieldsPage />
    </QueryClientProvider>
  )
  // Nor does it say which coin a pool takes, as every backend up to v0.39.0.
  expect(await screen.findByText(/does not say which coin a pool takes/)).toBeInTheDocument()
  expect(screen.queryByText(/No pool matched/)).toBeNull()
  await userEvent.click(screen.getByRole('tab', { name: 'Market' }))
  expect(await screen.findByText('Events unavailable: not supported by this backend version')).toBeInTheDocument()
  expect(await screen.findAllByText('USDC')).toHaveLength(1)
  // Treasuries, the money market, OFZ and corporate bonds.
  expect(await screen.findAllByText('Unavailable: not supported by this backend version')).toHaveLength(4)
})

it('asks the catalogue once which assets of the map are coins', async () => {
  vi.mocked(fetch).mockReset()
  vi.mocked(fetch).mockImplementation(async (url) => {
    const method = String(url).split('/').pop()
    const answers: Record<string, unknown> = {
      GetYieldRates: { sources: [{ source: 'defillama', available: true }], assetMatches: {} },
      GetHeatmap: { quoteAssetId: 'usd', nodes: [
        { id: 'gazp', assetId: 'gazp', label: 'GAZP', size: 30 }, { id: 'xmr', assetId: 'xmr', label: 'XMR', size: 10 },
      ] },
      ListAssets: { assets: [
        { id: 'gazp', symbol: 'GAZP', type: 'ASSET_TYPE_STOCK' }, { id: 'xmr', symbol: 'XMR', type: 'ASSET_TYPE_CRYPTOCURRENCY' },
      ] },
    }
    return new Response(JSON.stringify(answers[method ?? ''] ?? {}))
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <YieldsPage />
    </QueryClientProvider>
  )
  expect(await screen.findByText(/^No pool matched to: XMR\./)).toBeInTheDocument()
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/ListAssets'))).toHaveLength(1)
})

describe('while a source is still being read', () => {
  const MINUTE = 60_000
  const read = (source: string): YieldSource => ({ source, available: true })
  const reading: YieldSource = { source: 'fred', unavailableReason: 'not read yet', unreadKinds: ['YIELD_KIND_US_TREASURY'] }

  // Twice in one tree, as the two tabs of the page are: they share each request.
  /** Requests for Treasuries so far, answered with what `fred` gives for the nth of them. */
  function open(fred: (nth: number) => YieldSource | undefined | Promise<YieldSource>, others: Record<string, YieldSource> = {}) {
    vi.useFakeTimers()
    const asked: Record<string, number> = {}
    vi.mocked(fetch).mockReset()
    vi.mocked(fetch).mockImplementation(async (_, init) => {
      const kind: string = JSON.parse(String(init?.body)).kinds[0]
      asked[kind] = (asked[kind] ?? 0) + 1
      const source = kind === 'YIELD_KIND_US_TREASURY' ? await fred(asked[kind]) : (others[kind] ?? read('defillama'))
      if (!source) return new Response(JSON.stringify({ code: 'internal', message: 'down' }), { status: 500 })
      return new Response(JSON.stringify({ sources: [source] }))
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = renderHook(() => [useYieldRates(), useYieldRates()][0], {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    const fredNow = () => view.result.current.sources.find((s) => s.source === 'fred')
    return { asked, view, client, fredNow, treasuries: () => asked.YIELD_KIND_US_TREASURY }
  }
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

  afterEach(() => {
    focusManager.setFocused(undefined)
    vi.useRealTimers()
  })

  it('asks for that part alone again in a minute, and stops once it is read', async () => {
    const { asked, view, treasuries } = open((nth) => (nth < 3 ? reading : read('fred')))
    await pass(MINUTE - 1000)
    expect(treasuries()).toBe(1)
    await pass(2000)
    expect(treasuries()).toBe(2)
    await pass(10 * MINUTE)
    expect(treasuries()).toBe(3)
    expect(asked.YIELD_KIND_STABLECOIN).toBe(1)
    expect(asked.YIELD_KIND_MONEY_MARKET).toBe(1)
    expect(view.result.current.sources.find((s) => s.source === 'fred')?.available).toBe(true)
  })

  it('stops once it has failed', async () => {
    const { treasuries } = open((nth) => (nth < 2 ? reading : { source: 'fred', unavailableReason: 'status 503' }))
    await pass(10 * MINUTE)
    expect(treasuries()).toBe(2)
  })

  it('asks again when only a part of it is missing', async () => {
    const { treasuries } = open((nth) => (nth < 2 ? { ...reading, available: true } : read('fred')))
    await pass(10 * MINUTE)
    expect(treasuries()).toBe(2)
  })

  it('asks after 1, 1, 2 and 4 minutes, then says that it has given up', async () => {
    const { treasuries, view, fredNow } = open(() => reading)
    await pass(1000)
    for (const [minutes, asked] of [[1, 2], [1, 3], [1, 3], [1, 4], [3, 4]]) {
      await pass(minutes * MINUTE)
      expect(treasuries()).toBe(asked)
    }
    expect(fredNow()?.givenUp).toBeUndefined()
    expect(view.result.current.askAgain).toBeUndefined()
    await pass(MINUTE)
    expect(treasuries()).toBe(5)
    expect(fredNow()?.givenUp).toBe(true)
    await pass(20 * MINUTE)
    expect(treasuries()).toBe(5)
  })

  it('waits long enough for two reads in a row, the second begun by the request that finds the first one done', async () => {
    const step = 140_000
    let second: number | undefined
    const start = Date.now()
    const { fredNow } = open(() => {
      if (Date.now() - start >= step) second ??= Date.now()
      return second !== undefined && Date.now() - second >= step ? read('fred') : reading
    })
    await pass(10 * MINUTE)
    expect(fredNow()).toMatchObject({ available: true })
  })

  it('asks that part anew when the reader says so, and counts from the start', async () => {
    const { asked, treasuries, view, fredNow } = open(() => reading)
    await pass(10 * MINUTE)
    expect(treasuries()).toBe(5)
    act(() => view.result.current.askAgain?.())
    await pass(1000)
    expect(treasuries()).toBe(6)
    expect(fredNow()?.givenUp).toBeUndefined()
    await pass(30 * MINUTE)
    expect(treasuries()).toBe(10)
    expect(fredNow()?.givenUp).toBe(true)
    expect(asked.YIELD_KIND_STABLECOIN).toBe(1)
  })

  it('sends one request for two presses', async () => {
    const { treasuries, view } = open(() => reading)
    await pass(10 * MINUTE)
    act(() => {
      view.result.current.askAgain?.()
      view.result.current.askAgain?.()
    })
    await pass(1000)
    expect(treasuries()).toBe(6)
  })

  it.each([
    ['read', read('fred')],
    ['still being read', reading],
  ])('keeps the button while it asks, and the focus on the page once it is %s', async (_, last) => {
    let answer: (source: YieldSource) => void = () => {}
    const { client, treasuries } = open((nth) => (nth < 6 ? reading : new Promise((resolve) => (answer = resolve))))
    render(
      <QueryClientProvider client={client}>
        <YieldsPage />
      </QueryClientProvider>
    )
    await pass(10 * MINUTE)
    const button = screen.getByRole('button', { name: 'Ask again' })
    act(() => button.focus())
    fireEvent.click(button)
    await pass(1000)
    expect(button).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveFocus()
    fireEvent.click(button)
    await pass(1000)
    expect(treasuries()).toBe(6)

    answer(last)
    await pass(1000)
    expect(button).not.toBeInTheDocument()
    expect(screen.getByRole('tabpanel', { name: 'For my assets' })).toHaveFocus()
  })

  it('gives up when the requests themselves fail', async () => {
    const { treasuries, view } = open((nth) => (nth < 2 ? reading : undefined))
    await pass(60 * MINUTE)
    expect(treasuries()).toBe(5)
    expect(view.result.current.askAgain).toBeDefined()
  })

  it('counts from the start when a source that was read is being read again', async () => {
    const { treasuries, client } = open((nth) => (nth === 2 ? read('fred') : reading))
    await pass(5 * MINUTE)
    expect(treasuries()).toBe(2)
    act(() => void client.invalidateQueries({ queryKey: ['yields', 'rates', ['YIELD_KIND_US_TREASURY']] }))
    await pass(30 * MINUTE)
    expect(treasuries()).toBe(7)
  })

  it('does not ask from a hidden tab', async () => {
    const { treasuries } = open(() => reading)
    await pass(1000)
    focusManager.setFocused(false)
    await pass(10 * MINUTE)
    expect(treasuries()).toBe(1)
    focusManager.setFocused(true)
    await pass(MINUTE)
    expect(treasuries()).toBe(2)
  })

  it('does not ask again for a failed source, nor for pools, whose next read is minutes away', async () => {
    const { asked } = open(() => ({ source: 'fred', unavailableReason: 'status 503' }), {
      YIELD_KIND_STABLECOIN: { ...read('defillama'), unreadKinds: ['YIELD_KIND_LIQUID_STAKING'] },
    })
    await pass(10 * MINUTE)
    expect(asked).toEqual({ YIELD_KIND_STABLECOIN: 1, YIELD_KIND_US_TREASURY: 1, YIELD_KIND_MONEY_MARKET: 1 })
  })
})
