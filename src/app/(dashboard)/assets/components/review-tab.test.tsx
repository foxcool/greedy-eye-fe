import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { HeldAsset } from '@/hooks/use-held-assets'
import type { Asset } from '@/lib/api/backend-types'
import { ReviewTab } from './review-tab'

vi.mock('@/lib/auth/auth-context', () => ({ useAuth: () => ({ isAdmin: false }) }))

// Suspect is a review state: it belongs in this queue, but the backend counts it,
// so the page must not say it is out of the total.
it('queues a suspect asset for review and says it still counts', () => {
  const row = {
    assetId: 'a1', symbol: 'ODD', name: 'Odd token', accounts: [], state: 'counted',
    asset: { id: 'a1', symbol: 'ODD', name: 'Odd token', identityVerdict: 'suspect' } as Asset,
  } as unknown as HeldAsset
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewTab rows={[row]} />
    </QueryClientProvider>
  )
  expect(screen.getAllByText(/ODD/).length).toBeGreaterThan(0)
  expect(screen.getByText(/a suspect asset still counts until someone decides/)).toBeInTheDocument()
  expect(screen.queryByText(/kept out of your totals until reviewed/)).toBeNull()
})
