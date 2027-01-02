import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CashflowPage } from './cashflow-page'

const mode = vi.hoisted(() => ({ DEMO_MODE: false, USE_BACKEND: true }))
vi.mock('@/lib/config/data-source', () => mode)

// Invented events and figures.
const OUT = {
  eventId: 'out-1', accountName: 'Demo wallet', chain: 'eth', executedAt: '2026-11-12T14:03:00Z', value: '30000',
  amounts: [{ symbol: 'AAA', amount: '300000000', decimals: 6 }],
}
const arrival = (eventId: string, amount: string, value: string, more = {}) => ({
  arrival: { eventId, accountName: 'Demo vault', chain: 'polygon', value, amounts: [{ symbol: 'BBB', amount, decimals: 2 }] },
  secondsAfter: '120', lossValue: String(30000 - Number(value)), ...more,
})
const PAIR = { outflow: OUT, arrivals: [arrival('in-1', '29850', '29850', { suggested: true }), arrival('in-2', '28000', '28000')] }

let answers: Record<string, unknown>
let sent: { method: string; body: Record<string, unknown> }[]
let confirmed: boolean
let client: QueryClient

afterEach(() => { vi.useRealTimers() })

beforeEach(() => {
  // The second day of a year: the pair is outside the period on screen and inside the months of the burn.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-02T10:00:00Z') })
  Element.prototype.scrollIntoView = vi.fn()
  window.location.hash = ''
  sent = []
  confirmed = false
  const possible = () => (confirmed ? { value: '0' } : { events: 1, value: '30000' })
  answers = {
    ListPortfolios: (b: { sharedWithMe?: boolean }) => ({ portfolios: b.sharedWithMe ? [] : [{ id: 'p1', name: 'Main', marks: { inRunway: true } }] }),
    ListAccounts: { accounts: [] },
    GetAccountHealth: { accounts: [] },
    GetIncomeReport: { valueDecimals: 2 },
    GetSpendingReport: () => ({
      valueDecimals: 2, value: '50000',
      rows: [{ month: '2026-11-01T00:00:00Z', unclassified: true, value: '50000' }], possibleSwaps: possible(),
    }),
    GetRunway: () => ({
      valueDecimals: 2, months: { status: 'RUNWAY_STATUS_KNOWN', months: '9.5' },
      burn: { valueDecimals: 2, monthlyValue: '20000', possibleSwaps: possible(), observedPossibleSwapValue: confirmed ? '0' : '5000' },
    }),
    ListSwapCandidates: ({ from, to }: { from: string; to: string }) => ({
      searchEnabled: true, valueDecimals: 2,
      candidates: confirmed || OUT.executedAt < from || OUT.executedAt >= to ? [] : [PAIR],
    }),
    ConfirmSwap: (b: { dryRun?: boolean; arrivalEventId: string }) => {
      if (b.dryRun === false) confirmed = true
      return {
        dryRun: b.dryRun, valueDecimals: 2,
        swap: { outflow: OUT, arrivals: PAIR.arrivals.filter((a) => a.arrival.eventId === b.arrivalEventId) },
      }
    },
  }
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const method = String(input).split('/').pop()!
    const body = JSON.parse(String(init?.body ?? '{}'))
    sent.push({ method, body })
    const answer = typeof answers[method] === 'function' ? (answers[method] as (b: unknown) => unknown)(body) : answers[method]
    if (answer instanceof Promise) return answer as Promise<Response>
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer ?? {}))
  })
})

const refusal = (code: string, message: string, status = 400) => new Response(JSON.stringify({ code, message }), { status })
const requests = (method: string) => sent.filter((s) => s.method === method).map((s) => s.body)
function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <CashflowPage />
    </QueryClientProvider>
  )
}
const list = async () => within(await screen.findByRole('list', { name: 'Possible swaps' }))
const openDialog = async () => {
  await userEvent.click((await list()).getByRole('button', { name: /^Check 300 AAA/ }))
  return within(await screen.findByRole('dialog', { name: 'Is this your own swap?' }))
}
const commit = () => screen.getByRole('button', { name: 'Yes, my own swap' })

describe('possible swaps on the cash flow page', () => {
  it('names the sum beside spending and beside the burn, each with a way to the list', async () => {
    show()
    expect(await screen.findByText(/^1 outflow \(\$300\.00\) may be swaps/)).toBeInTheDocument()
    expect(within(await screen.findByTestId('runway-burn')).getByText(/^\$50\.00 of it may be swaps/)).toBeInTheDocument()
    await list()
    expect(screen.getAllByRole('link', { name: 'See the list' })).toHaveLength(2)
  })

  it('lists what left, what came back, and that more may fit', async () => {
    show()
    const swaps = await list()
    expect(swaps.getByText(/^300 AAA/)).toHaveTextContent('300 AAA ($300.00)')
    expect(swaps.getByText('2026-11-12 14:03 UTC from Demo wallet, eth')).toBeInTheDocument()
    expect(swaps.getByText(/^Came back/)).toHaveTextContent('Came back: 298.5 BBB ($298.50) to Demo vault, polygon, 2 min later')
    expect(swaps.getByText('1 more may fit')).toBeInTheDocument()
  })

  it('shows the plan first and writes only once told to, then reads the sums again', async () => {
    show()
    const dialog = await openDialog()
    expect(await dialog.findByRole('group', { name: 'Plan' })).toHaveTextContent(
      'Spending that counts this account will fall by $300.00, including the $1.50 the swap cost.'
    )
    expect(requests('ConfirmSwap')).toEqual([{ outflowEventId: 'out-1', arrivalEventId: 'in-1', dryRun: true, quoteAssetId: 'usd' }])

    await userEvent.click(commit())
    await waitFor(() => expect(screen.queryByText(/may be swaps/)).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Possible swaps' })).toBeNull())
    expect(screen.getByRole('status')).toHaveTextContent('Confirmed: 300 AAA is recorded as your own transfer.')
    expect(screen.getByRole('heading', { name: 'Possible swaps' })).toHaveFocus()
    expect(requests('ConfirmSwap').slice(1)).toEqual([{ outflowEventId: 'out-1', arrivalEventId: 'in-1', dryRun: false, quoteAssetId: 'usd' }])
  })

  it('plans anew for another arrival, and writes that one', async () => {
    show()
    const dialog = await openDialog()
    await userEvent.click(dialog.getByRole('radio', { name: /^280 BBB/ }))
    await waitFor(() => expect(dialog.getByRole('group', { name: 'Plan' })).toHaveTextContent('including the $20.00 the swap cost'))
    await userEvent.click(commit())
    await waitFor(() => expect(requests('ConfirmSwap').at(-1)).toMatchObject({ arrivalEventId: 'in-2', dryRun: false }))
  })

  it('chooses nothing itself when no arrival stands out', async () => {
    answers.ListSwapCandidates = {
      searchEnabled: true, valueDecimals: 2,
      candidates: [{ outflow: OUT, arrivals: PAIR.arrivals.map((a) => ({ ...a, suggested: undefined })) }],
    }
    show()
    expect((await list()).getByText('2 may fit, none stands out')).toBeInTheDocument()
    await openDialog()
    expect(commit()).toBeDisabled()
    expect(requests('ConfirmSwap')).toEqual([])
  })

  it('shows a refusal in the backend words and offers no write', async () => {
    answers.ConfirmSwap = () => refusal('failed_precondition', 'the arrival does not answer this outflow')
    show()
    await openDialog()
    expect(await screen.findByText('Cannot confirm: the arrival does not answer this outflow')).toBeInTheDocument()
    expect(commit()).toBeDisabled()
  })

  /** Answers a plan as usual and a write with what it is given. */
  function onWrite(write: () => unknown, planAfter?: () => unknown) {
    const plan = answers.ConfirmSwap as (b: unknown) => unknown
    let written = false
    answers.ConfirmSwap = (b: { dryRun?: boolean }) => {
      if (b.dryRun !== false) return written && planAfter ? planAfter() : plan(b)
      written = true
      return write()
    }
  }
  const openPlanned = async () => {
    const dialog = await openDialog()
    await dialog.findByRole('group', { name: 'Plan' })
    return dialog
  }

  it('reads everything again after a refused write, and writes only by a new plan', async () => {
    onWrite(() => refusal('aborted', 'the outflow changed meanwhile'), () => refusal('failed_precondition', 'the outflow is classified'))
    show()
    await openPlanned()
    const before = requests('GetSpendingReport').length
    const [lists, runways] = [requests('ListSwapCandidates').length, requests('GetRunway').length]
    await userEvent.click(commit())
    expect(await screen.findByText('Cannot confirm: the outflow changed meanwhile')).toBeInTheDocument()
    expect(await screen.findByText('Cannot confirm: the outflow is classified')).toBeInTheDocument()
    expect(commit()).toBeDisabled()
    await waitFor(() => expect(requests('ListSwapCandidates').length).toBeGreaterThan(lists))
    expect(requests('GetSpendingReport').length).toBeGreaterThan(before)
    expect(requests('GetRunway').length).toBeGreaterThan(runways)
  })

  it('sees that a write went through though its answer was lost', async () => {
    onWrite(
      () => { confirmed = true; return refusal('unavailable', 'gateway timeout', 504) },
      () => ({ dryRun: true, unchanged: true, valueDecimals: 2, swap: PAIR })
    )
    show()
    await openPlanned()
    await userEvent.click(commit())
    expect(await screen.findByText('This swap is confirmed already; there is nothing to write.')).toBeInTheDocument()
    expect(screen.queryByText(/^Cannot confirm/)).toBeNull()
    expect(commit()).toBeDisabled()
    await waitFor(() => expect(screen.queryByText(/may be swaps/)).toBeNull())
    expect(screen.queryByText(/^300 AAA/, { selector: 'li p' })).toBeNull()
  })

  it('cannot be told to write twice', async () => {
    onWrite(() => new Promise(() => {}))
    show()
    await openPlanned()
    await userEvent.click(commit())
    expect(await screen.findByRole('button', { name: 'Confirming…' })).toBeDisabled()
  })

  it('drops the reason of a refusal with the arrival it was about', async () => {
    onWrite(() => refusal('aborted', 'the outflow changed meanwhile'))
    show()
    const dialog = await openPlanned()
    await userEvent.click(commit())
    await screen.findByText('Cannot confirm: the outflow changed meanwhile')
    await userEvent.click(dialog.getByRole('radio', { name: /^280 BBB/ }))
    await waitFor(() => expect(screen.queryByText(/^Cannot confirm/)).toBeNull())
  })

  it('has nothing to write for a swap confirmed already', async () => {
    answers.ConfirmSwap = { dryRun: true, unchanged: true, valueDecimals: 2, swap: PAIR }
    show()
    await openDialog()
    expect(await screen.findByText('This swap is confirmed already; there is nothing to write.')).toBeInTheDocument()
    expect(commit()).toBeDisabled()
  })

  it('names what may make the list and the plan wrong', async () => {
    answers.ListSwapCandidates = { searchEnabled: true, valueDecimals: 2, candidates: [PAIR], warnings: ['an account cannot be read'] }
    answers.ConfirmSwap = { dryRun: true, valueDecimals: 2, swap: PAIR, warnings: ['this may be a plain transfer'] }
    show()
    await list()
    expect(screen.getByText('an account cannot be read')).toBeInTheDocument()
    await openDialog()
    expect(await screen.findByText('this may be a plain transfer')).toBeInTheDocument()
  })

  it('gives the focus back to the row when nothing was written', async () => {
    show()
    await openPlanned()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Check 300 AAA/ })).toHaveFocus())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('offers nothing to confirm where the confirmed arrival is gone and none fits', async () => {
    answers.ListSwapCandidates = { searchEnabled: true, valueDecimals: 2, candidates: [{ outflow: OUT, arrivalLost: true }] }
    show()
    const swaps = await list()
    expect(swaps.getByText(/gone from the ledger/)).toBeInTheDocument()
    expect(swaps.queryByRole('button')).toBeNull()
  })

  it.each([
    ['there is none', () => { confirmed = true }],
    ['the backend has no such call', () => {
      confirmed = true
      answers.ListSwapCandidates = () => new Response('not found', { status: 404 })
    }],
  ])('shows nothing when %s', async (_, arrange) => {
    arrange()
    show()
    await screen.findByText('9.5 months')
    await waitFor(() => expect(requests('ListSwapCandidates')).toHaveLength(1))
    await screen.findByText('Not classified')
    expect(screen.queryByText(/swap/i)).toBeNull()
  })

  it('leads to no list when the instance does not search', async () => {
    answers.ListSwapCandidates = {}
    show()
    await screen.findByText(/^1 outflow \(\$300\.00\) may be swaps/)
    await waitFor(() => expect(screen.queryByRole('link', { name: 'See the list' })).toBeNull())
    expect(screen.queryByRole('region', { name: 'Possible swaps' })).toBeNull()
  })

  it.each([[true], [false]])('says why the list is empty; speaks of others only when they count here: %s', async (shared) => {
    const fund = { id: 'fund', name: 'Trip fund', access: 'PORTFOLIO_ACCESS_LEVEL_VIEW', marks: { inRunway: true } }
    const mine = { id: 'p1', name: 'Main', marks: { inRunway: true } }
    answers.ListPortfolios = (b: { sharedWithMe?: boolean }) => ({ portfolios: b.sharedWithMe ? (shared ? [fund] : []) : [mine] })
    answers.ListSwapCandidates = { searchEnabled: true }
    // Only the burn speaks of swaps: they are outside the period.
    answers.GetSpendingReport = { valueDecimals: 2, value: '0', possibleSwaps: { value: '0' } }
    show()
    expect(await screen.findByText(/^None left the accounts you own\./)).toBeInTheDocument()
    expect(screen.queryByText(/its owner confirms them/) !== null).toBe(shared)
  })

  it('does not pass an old list for a fresh one when it cannot be read again', async () => {
    show()
    await list()
    answers.ListSwapCandidates = () => refusal('internal', 'the ledger is down', 500)
    await act(async () => { await client.refetchQueries({ queryKey: ['cashflow', 'swaps'] }) })
    expect(await screen.findByText('Possible swaps unavailable: the ledger is down')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Possible swaps' })).toBeNull()
  })

  it('shows a failure to read the list', async () => {
    answers.ListSwapCandidates = () => refusal('internal', 'the ledger is down', 500)
    show()
    expect(await screen.findByText('Possible swaps unavailable: the ledger is down')).toBeInTheDocument()
  })

  it.each(['PORTFOLIO_ACCESS_LEVEL_VIEW', 'PORTFOLIO_ACCESS_LEVEL_EDIT'])(
    'names the sum to a guest with %s and lets them confirm nothing',
    async (access) => {
      const fund = { id: 'fund', name: 'Trip fund', ownerName: 'Ann Demo', access, marks: { inRunway: true } }
      answers.ListPortfolios = (b: { sharedWithMe?: boolean }) => ({ portfolios: b.sharedWithMe ? [fund] : [] })
      show()
      await list()
      screen.getByRole('combobox', { name: 'Portfolio' }).focus()
      await userEvent.keyboard('{Enter}')
      await userEvent.click(await screen.findByRole('option', { name: 'Trip fund · Shared by Ann Demo' }))
      await waitFor(() => expect(requests('GetSpendingReport').at(-1)).toMatchObject({ portfolioId: 'fund' }))
      expect(await screen.findByText(/^1 outflow \(\$300\.00\) may be swaps/)).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Possible swaps' })).toBeNull()
      expect(screen.queryByRole('link', { name: 'See the list' })).toBeNull()
    }
  )

  it('scrolls to the list when a link from elsewhere led to it', async () => {
    window.location.hash = '#possible-swaps'
    show()
    await list()
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1))
  })
})
