import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
  expect(await screen.findByText('Events unavailable: not supported by this backend version')).toBeInTheDocument()
  expect(await screen.findAllByText('USDC')).toHaveLength(1)
  // Treasuries, the money market, OFZ and corporate bonds.
  expect(await screen.findAllByText('Unavailable: not supported by this backend version')).toHaveLength(4)
})
