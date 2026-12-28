import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Asset } from '@/lib/api/backend-types'
import { useCreateAccount, useDeleteAccount, useSyncAccount, useUpdateAccount } from './use-accounts'
import { useMergeAssets, useSetAssetVerdict } from './use-assets'
import { useCreateHolding, useDeleteHolding, useUpdateHolding } from './use-holdings'
import { useDeletePortfolio } from './use-portfolios'

const asset = (id: string) => ({ id, name: id, symbol: id, type: 'ASSET_TYPE_CRYPTOCURRENCY' }) as Asset

type Write = () => { mutateAsync: (input: never) => Promise<unknown> }
const writes: [string, Write, unknown][] = [
  ['creating a holding', useCreateHolding, { amount: '1', decimals: 0, assetId: 'a', accountId: 'c' }],
  ['updating a holding', useUpdateHolding, { id: 'h', excluded: true }],
  ['deleting a holding', useDeleteHolding, 'h'],
  ['creating an account', useCreateAccount, { name: 'n', type: 'ACCOUNT_TYPE_MANUAL' }],
  ['updating an account', useUpdateAccount, { id: 'c', portfolioId: 'p' }],
  ['deleting an account', useDeleteAccount, { id: 'c', cascade: true }],
  ['syncing an account', useSyncAccount, 'c'],
  ['setting a verdict', useSetAssetVerdict, { id: 'a', verdict: 'scam' }],
  ['deleting a portfolio', useDeletePortfolio, 'p'],
  ['merging assets', useMergeAssets, { source: asset('a'), target: asset('b') }],
]

beforeEach(() => {
  vi.mocked(fetch).mockImplementation(async () => new Response('{}', { status: 200 }))
})

it.each(writes)('%s refreshes the holdings, the portfolio summary, the heatmap and the payouts', async (_name, useWrite, input) => {
  const client = new QueryClient()
  const reads = [
    ['holdings', 'all'],
    ['portfolio', 'summary', { backend: true, portfolioId: undefined }],
    ['heatmap', 'balance', undefined, 'HEATMAP_WINDOW_24H'],
    ['payouts', null, 90],
  ]
  for (const key of reads) client.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

  const { result } = renderHook(() => useWrite(), { wrapper })
  await act(() => result.current.mutateAsync(input as never))

  const stale = reads.filter((key) => client.getQueryState(key)?.isInvalidated).map(([name]) => name)
  expect(stale).toEqual(['holdings', 'portfolio', 'heatmap', 'payouts'])
})

it('merging assets also refreshes the prices and the rules it moved', async () => {
  const client = new QueryClient()
  const reads = [
    ['price', 'latest', 'b', 'usd'],
    ['prices', 'backend'],
    ['price-history', 'b', 'usd', 30],
    ['pricing-status', ['b']],
    ['rules', 'p1'],
  ]
  for (const key of reads) client.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

  const { result } = renderHook(() => useMergeAssets(), { wrapper })
  await act(() => result.current.mutateAsync({ source: asset('a'), target: asset('b') }))

  expect(reads.filter((key) => !client.getQueryState(key)?.isInvalidated)).toEqual([])
})

it('deleting a portfolio refreshes the accounts it held', async () => {
  const client = new QueryClient()
  client.setQueryData(['accounts'], [])
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const { result } = renderHook(() => useDeletePortfolio(), { wrapper })
  await act(() => result.current.mutateAsync('p'))
  expect(client.getQueryState(['accounts'])?.isInvalidated).toBe(true)
})
