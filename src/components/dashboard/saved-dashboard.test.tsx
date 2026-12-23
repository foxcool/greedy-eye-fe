import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
  expect(await screen.findByText('RUONIA')).toBeInTheDocument()
  expect(screen.getByText(/USDS · sample-savings · Base: Available size fell since/)).toBeInTheDocument()
  expect(screen.getByText('Demo Issuer A 01')).toBeInTheDocument()
})
