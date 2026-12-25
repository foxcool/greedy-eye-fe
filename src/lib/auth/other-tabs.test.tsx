import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { act, render, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api/client'
import { AuthProvider, useAuth } from './auth-context'
import { ProtectedRoute } from './protected-route'

const replace = vi.fn()
const router = { replace }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

// The browser's channel: everybody on it hears a message except its sender.
let posted: unknown[]
let open: Set<FakeChannel>
class FakeChannel {
  onmessage: ((e: { data: unknown }) => void) | null = null
  constructor(readonly name: string) { open.add(this) }
  postMessage(data: unknown) {
    posted.push(data)
    for (const other of open) {
      if (other !== this && other.name === this.name) queueMicrotask(() => other.onmessage?.({ data }))
    }
  }
  close() { open.delete(this) }
}

// The server: one session for all tabs, as the cookie is one.
const ANN = 'ann@demo.test'
const BOB = 'bob@demo.test'
const TOTALS: Record<string, number> = { [ANN]: 31000, [BOB]: 7 }
let session: string | null
let accessExpired: boolean
let offline: boolean
let admins: string[]
/** Set to answer a call later than the server decided it. */
let hold: ((path: string) => Promise<void> | undefined) | undefined
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(`/${method}`)).length

function answer(path: string, body: { email?: string }): Response {
  const refusal = new Response('{}', { status: 401 })
  if (path === 'Login') { session = body.email!; accessExpired = false; return Response.json({ email: session }) }
  if (path === 'Logout') { session = null; return Response.json({}) }
  if (!session) return refusal
  if (path === 'Refresh') { accessExpired = false; return Response.json({}) }
  if (accessExpired) return refusal
  if (path === 'Verify') return Response.json({ email: session, roles: admins.includes(session) ? ['admin'] : [] })
  return Response.json({ total: TOTALS[session] })
}

beforeEach(() => {
  posted = []
  open = new Set()
  session = ANN
  accessExpired = false
  offline = false
  admins = [ANN]
  hold = undefined
  replace.mockReset()
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  vi.stubEnv('NEXT_PUBLIC_MOCK_USER_ID', '')
  vi.mocked(fetch).mockClear()
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (offline) throw new TypeError('Failed to fetch')
    const path = String(input).split('/').pop()!
    const res = answer(path, JSON.parse(String(init?.body ?? '{}')))
    await hold?.(path)
    return res
  })
})
afterEach(() => { vi.unstubAllEnvs() })

const readTotal = () => apiClient.post<{ total: number }>('/eye.v1.PortfolioService/Total', {})

function Page() {
  const { email, isAdmin } = useAuth()
  return <><p>{`${email} ${isAdmin ? 'admin' : 'reader'}`}</p>{TOTAL}</>
}
function Total() {
  const { data } = useQuery({ queryKey: ['portfolio'], queryFn: readTotal, retry: false, staleTime: Infinity })
  return <p>{`total ${data?.total ?? 'none'}`}</p>
}

// One element, as Next passes a page to its layout: a new person in the header
// does not by itself render it again.
const TOTAL = <Total />

function openTab() {
  const client = new QueryClient()
  const seen: { auth?: ReturnType<typeof useAuth> } = {}
  function Probe() {
    const auth = useAuth()
    useEffect(() => { seen.auth = auth })
    return <p>{auth.isLoading ? 'reading' : auth.isAuthenticated ? 'in' : 'out'}</p>
  }
  const { container } = render(
    <QueryClientProvider client={client}>
      <AuthProvider><Probe /><ProtectedRoute><Page /></ProtectedRoute></AuthProvider>
    </QueryClientProvider>
  )
  return { client, seen, ui: within(container) }
}
type Tab = ReturnType<typeof openTab>

const shows = async (tab: Tab, email: string, total: number, role: string) => {
  await tab.ui.findByText(`${email} ${role}`)
  await tab.ui.findByText(`total ${total}`)
}
const annsTab = async () => {
  const tab = openTab()
  await shows(tab, ANN, 31000, 'admin')
  return tab
}
/** Long enough for every answer and every message to be through. */
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 30)) })
const wake = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
const signIn = (tab: Tab, email: string) => act(() => tab.seen.auth!.login(email, 'demo'))
function gate() {
  let release!: () => void
  const wait = new Promise<void>((done) => { release = done })
  return { wait, release: () => act(async () => { release() }) }
}

describe('a change made in another tab', () => {
  it('signed out there: signed out here, with nothing kept', async () => {
    const [here, there] = [await annsTab(), await annsTab()]
    await act(() => there.seen.auth!.logout())
    await here.ui.findByText('out')
    expect(here.client.getQueryCache().getAll()).toHaveLength(0)
    expect(here.ui.queryByText(/ann@|total/)).toBeNull()
    expect(replace).toHaveBeenCalledWith('/login')
  })

  it('the session ran out there: signed out here', async () => {
    const [here] = [await annsTab(), await annsTab()]
    session = null
    // The handler belongs to the tab opened last.
    await act(async () => { await readTotal().catch(() => {}) })
    await here.ui.findByText('out')
    expect(posted).toHaveLength(1)
  })

  it('another person signed in there: header, access and data change here', async () => {
    const [here, there] = [await annsTab(), await annsTab()]
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
  })

  it('takes the old screen down before the answer, however fast it is', async () => {
    const [here, there] = [await annsTab(), await annsTab()]
    const verify = gate()
    hold = (path) => (path === 'Verify' ? verify.wait : undefined)
    await signIn(there, BOB)
    expect(here.ui.getByText('reading')).toBeInTheDocument()
    expect(here.ui.queryByText(/ann@|total/)).toBeNull()
    await verify.release()
    await shows(here, BOB, 7, 'reader')
  })

  it('a tab at the sign-in page follows a sign-in', async () => {
    session = null
    const [here, there] = [openTab(), openTab()]
    await here.ui.findByText('out')
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
  })

  it('is told without saying who', async () => {
    const tab = await annsTab()
    await signIn(tab, BOB)
    await act(() => tab.seen.auth!.logout())
    expect(posted).toEqual(['changed', 'changed'])
  })

  it('is told once: the tabs that hear it do not answer', async () => {
    const [, , there] = [await annsTab(), await annsTab(), await annsTab()]
    const before = calls('Verify')
    await signIn(there, BOB)
    await settle()
    expect(posted).toHaveLength(1)
    // One for each tab: two that were told, and the roles of the one that signed in.
    expect(calls('Verify') - before).toBe(3)
  })
})

describe('an answer that comes after the change', () => {
  it('to a read is dropped', async () => {
    const [here, there] = [await annsTab(), await annsTab()]
    const late = gate()
    hold = (path) => (path === 'Total' ? late.wait : undefined)
    act(() => { void here.client.resetQueries({ queryKey: ['portfolio'] }) })
    hold = undefined
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
    await late.release()
    await settle()
    expect(here.client.getQueryData(['portfolio'])).toEqual({ total: 7 })
    expect(here.ui.getByText('total 7')).toBeInTheDocument()
  })

  it.each(['onSuccess', 'onError', 'onSettled'] as const)('to a write puts nothing into the cache (%s)', async (callback) => {
    const [here, there] = [await annsTab(), await annsTab()]
    const late = gate()
    const write = here.client.getMutationCache().build(here.client, {
      mutationFn: async () => { await late.wait; if (callback === 'onError') throw new Error('refused') },
      [callback]: () => { here.client.setQueryData(['portfolio'], { total: 31000 }) },
    })
    const done = write.execute(undefined).catch(() => {})
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
    await late.release()
    await act(() => done)
    expect(here.client.getQueryData(['portfolio'])).toEqual({ total: 7 })
  })

  it('about who is signed in does not win over a newer one', async () => {
    const [here, there] = [await annsTab(), await annsTab()]
    const first = gate()
    hold = (path) => (path === 'Verify' ? first.wait : undefined)
    await wake() // held with Ann as the answer
    hold = undefined
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
    await first.release()
    await settle()
    await shows(here, BOB, 7, 'reader')
  })

  it('about the roles after a sign-in does not go to the next person', async () => {
    const [there, here] = [await annsTab(), await annsTab()]
    const late = gate()
    hold = (path) => (path === 'Verify' ? late.wait : undefined)
    await signIn(here, ANN)
    hold = undefined
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
    await late.release()
    await settle()
    await shows(here, BOB, 7, 'reader')
  })

  it('refusing an old request does not sign the new person out', async () => {
    const [there, here] = [await annsTab(), await annsTab()]
    const verify = gate()
    hold = (path) => (path === 'Verify' ? verify.wait : undefined)
    await signIn(there, BOB)
    // Refused before Bob came, heard of while his name is still being read.
    session = null
    await act(async () => { await readTotal().catch(() => {}) })
    session = BOB
    await verify.release()
    await shows(here, BOB, 7, 'reader')
    expect(posted).toHaveLength(1)
  })
})

describe('a tab that missed the message', () => {
  it('finds another person on waking, and tells nobody', async () => {
    const tab = await annsTab()
    session = BOB
    await wake()
    await shows(tab, BOB, 7, 'reader')
    expect(posted).toHaveLength(0)
  })

  it('finds nobody signed in on waking', async () => {
    const tab = await annsTab()
    session = null
    await wake()
    await tab.ui.findByText('out')
    expect(tab.client.getQueryCache().getAll()).toHaveLength(0)
  })

  it('does not ask while it is hidden', async () => {
    await annsTab()
    const before = calls('Verify')
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await wake()
    expect(calls('Verify')).toBe(before)
  })

  it.each(['offline', 'a failing auth service', 'a failing refresh'])('keeps the session when it wakes to %s, and asks again with the network', async (trouble) => {
    const tab = await annsTab()
    const healthy = vi.mocked(fetch).getMockImplementation()!
    if (trouble === 'offline') offline = true
    else vi.mocked(fetch).mockImplementation(async (input) =>
      new Response('{}', { status: trouble === 'a failing refresh' && String(input).endsWith('/Verify') ? 401 : 503 }))
    await wake()
    await settle()
    await shows(tab, ANN, 31000, 'admin')
    offline = false
    vi.mocked(fetch).mockImplementation(healthy)
    session = BOB
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await shows(tab, BOB, 7, 'reader')
  })
})

describe('the same person', () => {
  it('a token refresh clears nothing, reads nothing again and tells nobody', async () => {
    const [here, there] = [await annsTab(), await annsTab()]
    const verified = calls('Verify')
    accessExpired = true
    await act(async () => { await readTotal() })
    await settle()
    expect(calls('Refresh')).toBe(1)
    expect(calls('Verify')).toBe(verified)
    expect(posted).toHaveLength(0)
    for (const tab of [here, there]) expect(tab.client.getQueryData(['portfolio'])).toEqual({ total: 31000 })
  })

  it('waking up with an expired token keeps the screen and its data', async () => {
    const tab = await annsTab()
    const screen = tab.ui.getByText('total 31000')
    const read = calls('Total')
    accessExpired = true
    await wake()
    await settle()
    expect(calls('Refresh')).toBe(1)
    expect(calls('Total')).toBe(read)
    expect(tab.ui.getByText('total 31000')).toBe(screen)
    expect(posted).toHaveLength(0)
  })

  it('is the same however the email was typed at sign-in', async () => {
    session = null
    const tab = openTab()
    await tab.ui.findByText('out')
    await signIn(tab, 'Ann@Demo.test')
    session = ANN
    const screen = await tab.ui.findByText(/^total/)
    await wake()
    await tab.ui.findByText(`${ANN} admin`)
    expect(tab.ui.getByText(/^total/)).toBe(screen)
  })
})

describe('where there is nothing to follow, or nothing to follow it with', () => {
  it('a fixed user neither listens nor asks', async () => {
    vi.stubEnv('NEXT_PUBLIC_MOCK_USER_ID', 'local-user')
    const tab = openTab()
    await tab.ui.findByText('total 31000')
    expect(open.size).toBe(0)
    await act(() => tab.seen.auth!.logout())
    await wake()
    expect(tab.ui.getByText('out')).toBeInTheDocument()
  })

  it('a browser without the channel signs in and out, and finds the rest on waking', async () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const tab = await annsTab()
    await act(() => tab.seen.auth!.logout())
    await tab.ui.findByText('out')
    session = BOB
    await wake()
    await shows(tab, BOB, 7, 'reader')
  })
})
