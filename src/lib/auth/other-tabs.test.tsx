import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { toast, Toaster } from 'sonner'
import { apiClient, OutlivedSessionError } from '@/lib/api/client'
import { makeQueryClient } from '@/lib/config/query-client'
import { AuthProvider, useAuth } from './auth-context'
import { createPAT, listPATs } from './pat-api'
import { ProtectedRoute } from './protected-route'
import { SignOutButton } from './sign-out-button'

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
const idOf = (email: string) => `id of ${email}`
const TOTALS: Record<string, number> = { [ANN]: 31000, [BOB]: 7 }
let session: string | null
let accessExpired: boolean
let offline: boolean
let admins: string[]
/** Calls that fail: with a status, or without any answer, at once or never. */
let failing: Record<string, number | 'network' | 'hang'>
/** Whose session each write was carried out in. */
let written: string[]
let emailTaken: string[]
/** Accounts have no email, as after a sign-in with a wallet. */
let withoutEmail: boolean
/** Set to answer a call later than the server decided it. */
let hold: ((path: string) => Promise<void> | undefined) | undefined
const lastShown = () => new Headers(vi.mocked(fetch).mock.lastCall![1]?.headers).get('X-Expected-User-Id')
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(`/${method}`)).length

function answer(path: string, body: { email?: string }, shown: string | null): Response {
  const refusal = new Response('{}', { status: 401 })
  if (path === 'Login') { session = body.email!; accessExpired = false; return Response.json({ email: session }) }
  if (path === 'Logout') { session = null; return Response.json({}) }
  if (!session) return refusal
  if (path === 'Refresh') { accessExpired = false; return Response.json({}) }
  if (accessExpired) return refusal
  if (path === 'Verify') return Response.json(
    { userId: idOf(session), email: withoutEmail ? undefined : session, roles: admins.includes(session) ? ['admin'] : [] })
  if (shown && shown !== idOf(session)) return refusal
  if (emailTaken.includes(session)) return Response.json(
    { code: 'failed_precondition', message: 'this email already belongs to another account, contact the administrator' }, { status: 400 })
  if (path === 'Write' || path === 'CreatePersonalAccessToken') written.push(session)
  return Response.json({ total: TOTALS[session] })
}

beforeEach(() => {
  posted = []
  open = new Set()
  session = ANN
  accessExpired = false
  offline = false
  admins = [ANN]
  failing = {}
  written = []
  emailTaken = []
  withoutEmail = false
  hold = undefined
  replace.mockReset()
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  vi.stubEnv('NEXT_PUBLIC_MOCK_USER_ID', '')
  vi.mocked(fetch).mockClear()
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (offline) throw new TypeError('Failed to fetch')
    const path = String(input).split('/').pop()!
    const failure = failing[path]
    if (failure === 'network') throw new TypeError('Failed to fetch')
    if (failure === 'hang') return new Promise((_, reject) => { init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)) })
    const shown = new Headers(init?.headers).get('X-Expected-User-Id')
    const res = failure ? new Response('{}', { status: failure }) : answer(path, JSON.parse(String(init?.body ?? '{}')), shown)
    await hold?.(path)
    return res
  })
})
afterEach(() => { vi.unstubAllEnvs() })

const write = () => apiClient.post('/eye.v1.PortfolioService/Write', {})
const readTotal = () => apiClient.post<{ total: number }>('/eye.v1.PortfolioService/Total', {})

function Page() {
  const { email, isAdmin } = useAuth()
  return <><p>{`${email} ${isAdmin ? 'admin' : 'reader'}`}</p><SignOutButton />{TOTAL}</>
}
function Total() {
  const { data } = useQuery({ queryKey: ['portfolio'], queryFn: readTotal, retry: false, staleTime: Infinity })
  return <p>{`total ${data?.total ?? 'none'}`}</p>
}

// One element, as Next passes a page to its layout: a new person in the header
// does not by itself render it again.
const TOTAL = <Total />

function openTab() {
  const client = makeQueryClient()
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
/** Signing in while Verify is held: login() itself waits for it. */
const startSignIn = async (tab: Tab, email: string) => {
  let done!: Promise<void>
  await act(async () => { done = tab.seen.auth!.login(email, 'demo') })
  await settle()
  return { done }
}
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
    // The handlers belong to the tab opened last.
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
    const signingIn = await startSignIn(there, BOB)
    expect(here.ui.getByText('reading')).toBeInTheDocument()
    expect(here.ui.queryByText(/ann@|total/)).toBeNull()
    await verify.release()
    await signingIn.done
    for (const tab of [here, there]) await shows(tab, BOB, 7, 'reader')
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
    // One for each tab: two that were told, and the one that signed in.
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

  it('about who has just signed in does not win over the next person', async () => {
    const [there, here] = [await annsTab(), await annsTab()]
    const late = gate()
    hold = (path) => (path === 'Verify' ? late.wait : undefined)
    const signingIn = await startSignIn(here, ANN)
    hold = undefined
    await signIn(there, BOB)
    await shows(here, BOB, 7, 'reader')
    await late.release()
    await signingIn.done
    await settle()
    await shows(here, BOB, 7, 'reader')
    // Nor for a moment: a request made as Ann would have been refused.
    expect(calls('Refresh')).toBe(0)
  })

  it('refusing an old request does not sign the new person out', async () => {
    const [there, here] = [await annsTab(), await annsTab()]
    const verify = gate()
    hold = (path) => (path === 'Verify' ? verify.wait : undefined)
    const signingIn = await startSignIn(there, BOB)
    // Refused before Bob came, heard of while his name is still being read.
    session = null
    await act(async () => { await readTotal().catch(() => {}) })
    session = BOB
    await verify.release()
    await signingIn.done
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
    // Only a refused token is worth renewing.
    expect(calls('Refresh')).toBe(trouble === 'a failing refresh' ? 1 : 0)
    offline = false
    vi.mocked(fetch).mockImplementation(healthy)
    session = BOB
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await shows(tab, BOB, 7, 'reader')
  })
})

describe('a tab that has not learned of the change yet', () => {
  it.each([
    ['write', write], ['read', readTotal], ['token request', () => createPAT('mcp')], ['list of tokens', listPATs],
  ])('has its %s refused, and shows the person who is signed in', async (_, request) => {
    const tab = await annsTab()
    session = BOB
    await act(() => expect(request()).rejects.toBeInstanceOf(OutlivedSessionError))
    await shows(tab, BOB, 7, 'reader')
    expect(written).toEqual([])
    expect(posted).toHaveLength(0)
    await act(async () => { await write() })
    expect(written).toEqual([BOB])
  })

  it('tells people apart who have no email', async () => {
    withoutEmail = true
    const tab = openTab()
    await tab.ui.findByText('total 31000')
    session = BOB
    await wake()
    await tab.ui.findByText('total 7')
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
    // One, to learn whose session was renewed.
    expect(calls('Verify') - verified).toBe(1)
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

  it('is the same when Verify did not answer the sign-in, however the email was typed', async () => {
    session = null
    const tab = openTab()
    await tab.ui.findByText('out')
    failing.Verify = 503
    await signIn(tab, 'Ann@Demo.test')
    session = ANN
    const screen = await tab.ui.findByText(/^total/)
    // Not known yet, so nothing is claimed.
    await act(async () => { await write() })
    expect(lastShown()).toBeNull()

    failing = {}
    await wake()
    await tab.ui.findByText(`${ANN} admin`)
    expect(tab.ui.getByText(/^total/)).toBe(screen)
    await act(async () => { await write() })
    expect(lastShown()).toBe(idOf(ANN))
  })
})

describe('where there is nothing to follow, or nothing to follow it with', () => {
  it('a fixed user neither listens nor asks', async () => {
    vi.stubEnv('NEXT_PUBLIC_MOCK_USER_ID', 'local-user')
    const tab = openTab()
    await tab.ui.findByText('total 31000')
    expect(open.size).toBe(0)
    expect(lastShown()).toBeNull()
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

describe('only a refusal ends the session', () => {
  it.each([
    ['Refresh', 500], ['Refresh', 429], ['Refresh', 'network'], ['Refresh', 'hang'], ['Verify', 503], ['Verify', 'hang'],
  ] as const)('%s answering %s fails the request and leaves every tab as it is', async (call, how) => {
    const tabs = [await annsTab(), await annsTab()]
    const screens = tabs.map((tab) => tab.ui.getByText('total 31000'))
    accessExpired = true
    failing[call] = how
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20))
    await act(async () => { await expect(write()).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/did not answer/) }) })
    await settle()
    tabs.forEach((tab, i) => expect(tab.ui.getByText('total 31000')).toBe(screens[i]))
    expect(posted).toHaveLength(0)
    expect(replace).not.toHaveBeenCalled()
    expect(written).toEqual([])
    expect(limit.mock.calls.every(([ms]) => ms === 10_000)).toBe(true)

    failing = {}
    limit.mockRestore()
    await act(async () => { await write() })
    expect(written).toEqual([ANN])
  })

  it('no refresh token left is a refusal', async () => {
    const tab = await annsTab()
    accessExpired = true
    failing.Refresh = 400
    await act(async () => { await write().catch(() => {}) })
    expect(tab.ui.getByText('out')).toBeInTheDocument()
  })
})

describe('a request that outlived its session', () => {
  const outlived = (request: Promise<unknown>) => expect(request).rejects.toBeInstanceOf(OutlivedSessionError)

  it.each([['write', write], ['read', readTotal]])('a %s is not repeated when the renewed session is another person\'s', async (_, request) => {
    const tab = await annsTab()
    accessExpired = true
    // Bob signed in next to it, and the message has not come yet.
    hold = async (path) => { if (path.match(/Write|Total/) && accessExpired) session = BOB }
    const sent = () => calls('Write') + calls('Total')
    const before = sent()
    await act(() => outlived(request()))
    // The one refused, and for the new person's page its own read.
    await shows(tab, BOB, 7, 'reader')
    expect(sent() - before).toBe(2)
    expect(written).toEqual([])
    expect(posted).toHaveLength(0)
  })

  it('is not repeated when the change is heard of during the refresh', async () => {
    const [there, here] = [await annsTab(), await annsTab()]
    accessExpired = true
    const refresh = gate()
    hold = (path) => (path === 'Refresh' ? refresh.wait : undefined)
    const late = outlived(write())
    await settle()
    await signIn(there, BOB)
    await refresh.release()
    await act(() => late)
    await shows(here, BOB, 7, 'reader')
    expect(written).toEqual([])
  })

  it('refused late, it does not sign out whoever came after in the same tab', async () => {
    const [neighbour, tab] = [await annsTab(), await annsTab()]
    session = null
    const refresh = gate()
    hold = (path) => (path === 'Refresh' ? refresh.wait : undefined)
    const late = outlived(write())
    await settle()
    hold = undefined
    await act(() => tab.seen.auth!.logout())
    await signIn(tab, BOB)
    const said = posted.length
    await refresh.release()
    await act(() => late)
    await settle()
    for (const each of [tab, neighbour]) await shows(each, BOB, 7, 'reader')
    expect(posted).toHaveLength(said)
  })

  it('made while nobody was signed in, it is not carried out for whoever signs in', async () => {
    session = null
    const tab = openTab()
    await tab.ui.findByText('out')
    const refused = gate()
    hold = (path) => (path === 'Write' ? refused.wait : undefined)
    const late = outlived(write())
    await settle()
    await signIn(tab, BOB)
    await refused.release()
    await act(() => late)
    await shows(tab, BOB, 7, 'reader')
    expect(written).toEqual([])
  })

  it('leaves its refresh behind: the next session makes its own', async () => {
    const tab = await annsTab()
    session = null
    const refresh = gate()
    hold = (path) => (path === 'Refresh' ? refresh.wait : undefined)
    const late = outlived(write())
    await settle()
    hold = undefined
    await signIn(tab, BOB)
    accessExpired = true
    await act(async () => { await write() })
    expect(written).toEqual([BOB])
    await refresh.release()
    await act(() => late)
  })

  it.each([
    ['a call', () => write(), 'Write'],
    ['a refusal that closes every page', () => { emailTaken = [ANN]; return write() }, 'Write'],
    ['a token request', () => createPAT('mcp'), 'CreatePersonalAccessToken'],
  ])('%s gives its answer to nobody, and shows no error', async (_, request, path) => {
    const tab = await annsTab()
    const error = vi.spyOn(toast, 'error')
    const answered = gate()
    hold = (asked) => (asked === path ? answered.wait : undefined)
    const late = outlived(tab.client.getMutationCache().build(tab.client, { mutationFn: request }).execute(undefined))
    await settle()
    await signIn(tab, BOB)
    await answered.release()
    await act(() => late)
    expect(error).not.toHaveBeenCalled()
    await shows(tab, BOB, 7, 'reader')
  })
})

describe('signing out', () => {
  const press = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })) })

  it.each([500, 'network'] as const)('that failed (%s) says so, keeps the person in, and can be repeated', async (how) => {
    const tab = await annsTab()
    render(<Toaster theme="light" />)
    failing.Logout = how
    await press()
    expect(await screen.findByText('You are still signed in')).toBeInTheDocument()
    await shows(tab, ANN, 31000, 'admin')
    expect(replace).not.toHaveBeenCalled()
    expect(posted).toHaveLength(0)

    failing = {}
    await press()
    await tab.ui.findByText('out')
    expect(replace).toHaveBeenCalledWith('/login')
    await vi.waitFor(() => expect(screen.queryByText('You are still signed in')).toBeNull())
  })
})

describe('an email that belongs to another account', () => {
  it('is one screen instead of the page, with a way out for the next person', async () => {
    emailTaken = [ANN]
    const tab = openTab()
    await tab.ui.findByRole('heading', { name: 'This account cannot be used here' })
    expect(tab.ui.getByText(new RegExp(ANN))).toBeInTheDocument()
    expect(tab.ui.queryByText(/^total/)).toBeNull()

    await wake()
    await settle()
    expect(tab.ui.getByRole('heading')).toBeInTheDocument()

    await act(async () => { fireEvent.click(tab.ui.getByRole('button', { name: 'Sign out' })) })
    await tab.ui.findByText('out')
    await signIn(tab, BOB)
    await shows(tab, BOB, 7, 'reader')
  })

  it('is not any other refusal', async () => {
    const tab = await annsTab()
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ code: 'failed_precondition', message: 'asset is in use' }, { status: 400 }))
    await act(async () => { await write().catch(() => {}) })
    await shows(tab, ANN, 31000, 'admin')
  })
})
