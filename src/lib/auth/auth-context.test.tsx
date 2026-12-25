import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiClient } from '@/lib/api/client'
import { AuthProvider, useAuth } from './auth-context'

const replace = vi.fn()
const router = { replace }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const seen: { auth?: ReturnType<typeof useAuth> } = {}
let client: QueryClient
let expired: boolean
let session: string
function Probe() {
  const auth = useAuth()
  useEffect(() => {
    seen.auth = auth
  })
  return <p>{auth.isLoading ? 'loading' : auth.isAuthenticated ? `in as ${auth.email}` : 'out'}</p>
}

beforeEach(() => {
  expired = false
  session = 'ann'
  replace.mockReset()
  vi.stubEnv('NEXT_PUBLIC_MOCK_USER_ID', '')
  vi.mocked(fetch).mockImplementation(async (input) => {
    if (expired) return new Response('{}', { status: 401 })
    if (/\/(Login|Register)$/.test(String(input))) session = 'bob'
    return Response.json({ userId: session, email: `${session}@demo.test` })
  })
})

// Portfolios of the person before must not be on screen for the one after.
describe('what one person read is not kept for the next', () => {
  const signedInWithData = async () => {
    client = new QueryClient()
    render(<QueryClientProvider client={client}><AuthProvider><Probe /></AuthProvider></QueryClientProvider>)
    await screen.findByText('in as ann@demo.test')
    client.setQueryData(['portfolio', 'summary'], { totalValue: 31000 })
  }
  const kept = () => client.getQueryCache().getAll().length

  it('on signing out', async () => {
    await signedInWithData()
    await act(() => seen.auth!.logout())
    expect(screen.getByText('out')).toBeInTheDocument()
    expect(kept()).toBe(0)
  })

  it.each(['login', 'register'] as const)('on %s, when the last session ended elsewhere', async (how) => {
    await signedInWithData()
    await act(() => seen.auth![how]('bob@demo.test', 'demo'))
    expect(screen.getByText('in as bob@demo.test')).toBeInTheDocument()
    expect(kept()).toBe(0)
  })

  it('when the session runs out, which also signs the person out', async () => {
    await signedInWithData()
    expired = true
    await act(async () => { await apiClient.post('/eye.v1.PortfolioService/ListPortfolios', {}).catch(() => {}) })
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'))
    expect(screen.getByText('out')).toBeInTheDocument()
    expect(kept()).toBe(0)
  })
})
