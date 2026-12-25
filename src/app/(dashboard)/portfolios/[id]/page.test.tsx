import { act, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Portfolio } from '@/lib/api/backend-types'
import PortfolioDetailPage from './page'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }))

const portfolio: Portfolio = { id: 'p1', userId: 'u', name: 'main', createdAt: '2026-01-01T00:00:00Z', updatedAt: '' }

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.mocked(fetch).mockImplementation(async (input) => {
    const url = String(input)
    const body = url.endsWith('/GetPortfolio') ? portfolio
      : url.endsWith('/ListPortfolios') ? { portfolios: [portfolio] }
      : url.endsWith('/CalculatePortfolioValue') ? { portfolioId: 'p1', totalValueAmount: '1234567', decimals: 2 }
      : {}
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
})

it('shows a fractional total as the same text in the page header and the Overview card', async () => {
  // Already settled, as Next hands it over, so that use() does not suspend.
  const value = { id: 'p1' }
  const params = Object.assign(Promise.resolve(value), { status: 'fulfilled', value })
  await act(async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PortfolioDetailPage params={params} />
      </QueryClientProvider>
    )
  })

  const card = (await screen.findByText('Total portfolio value')).parentElement!
  const header = screen.getByText('Total value').parentElement!
  expect(within(card).getByText('$12,346')).toBeInTheDocument()
  expect(within(header).getByText('$12,346')).toBeInTheDocument()
})
