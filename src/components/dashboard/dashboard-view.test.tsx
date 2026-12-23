import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { parseDashboardConfig } from '@/lib/config/dashboard-widgets'
import { DashboardView } from './dashboard-view'

// Demo mode: the layout lives in localStorage and the tiles show demo data.
vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: true, USE_BACKEND: false }))
vi.mock('@/hooks/use-portfolios', () => ({ usePortfolios: () => ({ data: [] }) }))

const STORAGE_KEY = 'greedy-eye.dashboard.v1'

// A layout saved before the runway widget existed.
const saved = {
  version: 1,
  widgets: [{ id: 'rates', type: 'interest-rates', params: {}, order: 0, size: 's' }],
}

beforeEach(() => window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)))

function mount() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DashboardView />
    </QueryClientProvider>
  )
}

describe('the runway widget on the dashboard', () => {
  it('leaves an already saved layout as it was', async () => {
    mount()
    expect(await screen.findByText('US Fed funds rate')).toBeInTheDocument()
    expect(screen.queryByText('Runway')).toBeNull()
  })

  it('is added from the edit mode, saved, and read back', async () => {
    mount()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add widget' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Runway/ }))

    expect(await screen.findByText('16.1 months')).toBeInTheDocument()
    const stored = parseDashboardConfig(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!))
    expect(stored?.widgets.map(w => w.type)).toEqual(['interest-rates', 'runway'])
  })
})
