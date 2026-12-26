import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { HeldAsset } from '@/hooks/use-held-assets'
import { AssetsView } from './assets-view'

let isAdmin = false
let held: Partial<HeldAsset>[] = []
vi.mock('@/lib/auth/auth-context', () => ({ useAuth: () => ({ isAdmin }) }))
vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/assets',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/hooks/use-held-assets', () => ({
  useHeldAssets: () => ({ data: held, totalValue: 0, isLoading: false, isValuing: false, error: null }),
}))

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AssetsView />
    </QueryClientProvider>
  )
}

// Catalogue rows are created by admins and sync only; the backend enforces it,
// the page just must not offer what will be refused.
describe('AssetsView create entry point', () => {
  it('offers Add asset to an admin', () => {
    isAdmin = true
    renderView()
    expect(screen.getByRole('button', { name: 'Add asset' })).toBeInTheDocument()
  })

  it('hides Add asset from a non-admin', () => {
    isAdmin = false
    renderView()
    expect(screen.queryByRole('button', { name: 'Add asset' })).not.toBeInTheDocument()
  })
})

describe('AssetsView header', () => {
  it('counts the same unpriced rows as the filter below it', () => {
    held = [{
      assetId: 'a-1', symbol: 'PART', name: 'Part', quantity: 1, positions: 2, state: 'counted',
      accounts: [], value: 1, percentage: 1, unpriced: false, partlyUnpriced: true,
    }]
    renderView()
    expect(screen.getByText(/1 held/)).toHaveTextContent('1 unpriced')
    held = []
  })
})
