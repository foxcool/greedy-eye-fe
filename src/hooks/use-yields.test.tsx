import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { YieldsPage } from '@/components/yields/yields-view'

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
