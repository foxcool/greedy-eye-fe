import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { parseDashboardConfig } from '@/lib/config/dashboard-widgets'
import { DashboardView } from './dashboard-view'

// Demo mode keeps the layout in localStorage, in the document the backend stores.
const STORAGE_KEY = 'greedy-eye.dashboard.v1'

const TYPES = ['portfolio-value', 'heatmap', 'top-holdings', 'interest-rates', 'markets', 'crypto-overview', 'news']
const saved = {
  version: 1,
  widgets: TYPES.map((type, order) => ({ id: `w${order}`, type, params: {}, order, size: 'm' })),
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

// Said outright: the dev container's environment names a backend.
vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: true, USE_BACKEND: false }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

beforeEach(() => {
  vi.mocked(fetch).mockImplementation(async () => new Response('{}', { status: 200 }))
})

function show(config: unknown) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DashboardView />
    </QueryClientProvider>
  )
}

it('reads a layout saved before the yields widget as it was', () => {
  expect(parseDashboardConfig(saved)).toEqual(saved)
})

it('still draws that layout, without adding the widget to it', async () => {
  show(saved)
  expect(await screen.findByText('Interest rates')).toBeInTheDocument()
  expect(screen.getByText('Financial news')).toBeInTheDocument()
  expect(screen.queryByText('Yields')).toBeNull()
})

it('draws the yields widget from a saved layout, from demo data', async () => {
  show({ version: 1, widgets: [{ id: 'y', type: 'yields', params: {}, order: 0, size: 'l' }] })
  expect(await screen.findByText('2 open pool events')).toBeInTheDocument()
  expect(screen.getByText('risk-free 4.20%')).toBeInTheDocument()
  expect(screen.getByText(/About your USDT\./)).toBeInTheDocument()
})

it('draws the payouts widget from demo data, for the period it was saved with', async () => {
  show({ version: 1, widgets: [{ id: 'p', type: 'payouts', params: { portfolioId: '', days: '30' }, order: 0, size: 'l' }] })
  expect(await screen.findByText('Demo data, next 30 days')).toBeInTheDocument()
  const rows = within(await screen.findByRole('list', { name: 'Payouts by date' })).getAllByRole('listitem')
  expect(rows).toHaveLength(5)
  expect(rows[0]).toHaveTextContent('DEMO-S1')
  // The demo has no asset cards to open, and asks no backend.
  expect(screen.queryByRole('link', { name: /DEMO/ })).toBeNull()
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('GetUpcomingPayouts'))).toEqual([])
})
