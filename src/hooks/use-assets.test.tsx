import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useDeleteAssetExternalRef } from './use-assets'

vi.mock('@/lib/api/assets-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/assets-api')>()),
  deleteAssetExternalRef: vi.fn(async () => undefined),
}))

describe('useDeleteAssetExternalRef', () => {
  it('refreshes the list reads as well as the card, since both carry refs', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    // A list read that loaded a coingecko ref before the unbind.
    client.setQueryData(['assets', 'search', 'btc', [], 50], { assets: [] })
    client.setQueryData(['asset', 'a1'], { id: 'a1' })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )

    const { result } = renderHook(() => useDeleteAssetExternalRef(), { wrapper })
    await act(() => result.current.mutateAsync({ assetId: 'a1', id: 'ref1' }))

    expect(client.getQueryState(['asset', 'a1'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['assets', 'search', 'btc', [], 50])?.isInvalidated).toBe(true)
  })
})
