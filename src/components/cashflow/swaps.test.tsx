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

interface ClassifyBody { classifications: { eventId: string; kind: string; categoryId: string }[]; dryRun?: boolean }

let answers: Record<string, unknown>
let sent: { method: string; body: Record<string, unknown> }[]
/** Whether the pair was answered, either way: it is then in no list and in no sum in doubt. */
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
    ListExpenseCategories: {
      categories: [
        { id: 'c-rent', name: 'Rent', parentId: 'c-home' },
        { id: 'c-food', name: 'Food', system: true },
        { id: 'c-home', name: 'Housing', system: true },
      ],
    },
    ClassifyOutflows: (b: ClassifyBody) => {
      const [item] = b.classifications
      const known = item.eventId === OUT.eventId && item.kind === 'EXPENSE_KIND_SPEND' && ['c-rent', 'c-food', 'c-home'].includes(item.categoryId)
      if (!known) return { dryRun: b.dryRun, failed: 1, items: [{ eventId: item.eventId, error: 'the stub knows no such outflow' }] }
      if (b.dryRun === false) confirmed = true
      return { dryRun: b.dryRun, changed: 1, spendEvents: 1, items: [item] }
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
    expect(swaps.queryByRole('button', { name: /^Check/ })).toBeNull()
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

describe('an outflow that was spending', () => {
  const record = () => screen.getByRole('button', { name: 'Yes, it was spending' })
  const openSpending = async () => {
    await userEvent.click((await list()).getByRole('button', { name: /^It was spending: 300 AAA/ }))
    return within(await screen.findByRole('dialog', { name: 'Was this spending?' }))
  }
  const choose = async (category: string) => {
    const select = await screen.findByRole('combobox', { name: 'Category' })
    select.focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.click(await screen.findByRole('option', { name: category }))
  }
  const planned = async (category = 'Food') => {
    const dialog = await openSpending()
    await choose(category)
    await dialog.findByRole('group', { name: 'Plan' })
    await waitFor(() => expect(record()).toBeEnabled())
    return dialog
  }
  const item = (categoryId: string) => [{ eventId: 'out-1', kind: 'EXPENSE_KIND_SPEND', categoryId }]
  /** Answers a plan as usual, until a write is tried; then the write and the plans after it with what is given. */
  function onWrite(write: () => unknown, planAfter?: () => unknown) {
    const plan = answers.ClassifyOutflows as (b: ClassifyBody) => unknown
    let written = false
    answers.ClassifyOutflows = (b: ClassifyBody) => {
      if (b.dryRun !== false) return written && planAfter ? planAfter() : plan(b)
      written = true
      return write()
    }
  }

  it('asks for a category, shows the plan, and writes only once told to', async () => {
    show()
    const dialog = await openSpending()
    expect(record()).toBeDisabled()
    expect(requests('ClassifyOutflows')).toEqual([])

    await choose('Housing: Rent')
    expect(await dialog.findByRole('group', { name: 'Plan' })).toHaveTextContent(
      'It will be recorded as spending under Housing: Rent. Spending that counts this account keeps it, and it will no longer be among the possible swaps.'
    )
    await waitFor(() => expect(record()).toBeEnabled())
    expect(requests('ClassifyOutflows')).toEqual([{ classifications: item('c-rent'), dryRun: true }])

    await userEvent.click(record())
    await waitFor(() => expect(screen.queryByText(/may be swaps/)).toBeNull())
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Possible swaps' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Recorded: 300 AAA is spending under Housing: Rent.')
    expect(screen.getByRole('heading', { name: 'Possible swaps' })).toHaveFocus()
    expect(requests('ClassifyOutflows').slice(1)).toEqual([{ classifications: item('c-rent'), dryRun: false }])
    expect(requests('ConfirmSwap')).toEqual([])
    // The reader's own: a portfolio named would ask for its owner's.
    expect(requests('ListExpenseCategories')).toEqual([{}])
  })

  it('lists subcategories under their own', async () => {
    show()
    await openSpending()
    ;(await screen.findByRole('combobox', { name: 'Category' })).focus()
    await userEvent.keyboard('{Enter}')
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Food', 'Housing', 'Housing: Rent'])
  })

  it('plans anew for another category, and writes that one', async () => {
    show()
    await planned('Food')
    await choose('Housing')
    expect(await screen.findByText(/recorded as spending under Housing\./)).toBeInTheDocument()
    await waitFor(() => expect(record()).toBeEnabled())
    await userEvent.click(record())
    await waitFor(() => expect(requests('ClassifyOutflows').at(-1)).toEqual({ classifications: item('c-home'), dryRun: false }))
  })

  it('takes a refusal inside a successful answer for a refusal', async () => {
    answers.ClassifyOutflows = { dryRun: true, failed: 1, items: [{ eventId: 'out-1', error: 'outflow event not found' }] }
    show()
    await openSpending()
    await choose('Food')
    expect(await screen.findByText('Cannot record: outflow event not found')).toBeInTheDocument()
    expect(record()).toBeDisabled()
  })

  it('does not report a write refused inside a successful answer as done', async () => {
    onWrite(() => ({ failed: 1, items: [{ eventId: 'out-1', error: 'event is not an outflow candidate' }] }))
    show()
    await planned()
    const [lists, runways, reports] = ['ListSwapCandidates', 'GetRunway', 'GetSpendingReport'].map((m) => requests(m).length)
    await userEvent.click(record())
    expect(await screen.findByText('Cannot record: event is not an outflow candidate')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    // Hidden from the tree of roles while the dialog is open.
    expect(screen.getByRole('status', { hidden: true })).toBeEmptyDOMElement()
    // One is the check before the write.
    await waitFor(() => expect(requests('ListSwapCandidates').length).toBeGreaterThan(lists + 1))
    expect(requests('GetRunway').length).toBeGreaterThan(runways)
    expect(requests('GetSpendingReport').length).toBeGreaterThan(reports)
  })

  it('sees that a write went through though its answer was lost', async () => {
    onWrite(
      () => { confirmed = true; return refusal('unavailable', 'gateway timeout', 504) },
      () => ({ dryRun: true, unchangedCount: 1, items: [{ ...item('c-food')[0], unchanged: true }] })
    )
    show()
    await planned()
    await userEvent.click(record())
    expect(await screen.findByText('It is recorded so already; there is nothing to write.')).toBeInTheDocument()
    expect(screen.queryByText(/^Cannot record/)).toBeNull()
    expect(record()).toBeDisabled()
  })

  it('writes nothing over an answer given meanwhile', async () => {
    show()
    await list()
    // Confirmed in another tab. The plan does not tell, and the write would undo it.
    confirmed = true
    await openSpending()
    await choose('Food')
    expect(await screen.findByText('It is no longer among the possible swaps: it was answered meanwhile. There is nothing to write.')).toBeInTheDocument()
    expect(record()).toBeDisabled()
  })

  const writes = () => requests('ClassifyOutflows').filter((b) => b.dryRun === false)

  it.each([['', undefined], [' and another category is chosen after', 'Housing']])(
    'does not write over an answer given while the dialog is open%s', async (_, then) => {
      show()
      await planned()
      // In another tab. Nothing tells this one.
      confirmed = true
      if (then) {
        await choose(then)
        await screen.findByText(/recorded as spending under Housing\./)
        await waitFor(() => expect(record()).toBeEnabled())
      }
      await userEvent.click(record())
      expect(await screen.findByText(
        'Cannot record: it is no longer among the possible swaps, so it was answered meanwhile. Nothing was written.'
      )).toBeInTheDocument()
      expect(writes()).toEqual([])
      expect(screen.getByRole('status', { hidden: true })).toBeEmptyDOMElement()
      await waitFor(() => expect(record()).toBeDisabled())
    }
  )

  it('does not write when it cannot check that first', async () => {
    show()
    await planned()
    const read = answers.ListSwapCandidates
    answers.ListSwapCandidates = () => refusal('internal', 'the ledger is down', 500)
    await userEvent.click(record())
    expect(await screen.findByText(
      'Cannot record: whether it was answered meanwhile could not be checked (the ledger is down). Nothing was written.'
    )).toBeInTheDocument()
    expect(writes()).toEqual([])
    answers.ListSwapCandidates = read
  })

  it('checks over the days of the list, and only then writes', async () => {
    show()
    await planned()
    const before = sent.length
    await userEvent.click(record())
    await waitFor(() => expect(writes()).toHaveLength(1))
    const [check, write] = sent.slice(before)
    expect(check).toEqual({ method: 'ListSwapCandidates', body: requests('ListSwapCandidates')[0] })
    expect(write).toMatchObject({ method: 'ClassifyOutflows', body: { dryRun: false } })
  })

  it('takes an answer that names no outflow for a failure', async () => {
    answers.ClassifyOutflows = { dryRun: true }
    show()
    await openSpending()
    await choose('Food')
    expect(await screen.findByText('Cannot record: the backend did not say what became of the outflow')).toBeInTheDocument()
    expect(record()).toBeDisabled()
  })

  it('has nothing to write for what is recorded so already, though the list has it still', async () => {
    answers.ClassifyOutflows = { dryRun: true, unchangedCount: 1, items: [{ ...item('c-food')[0], unchanged: true }] }
    show()
    await openSpending()
    await choose('Food')
    expect(await screen.findByText('It is recorded so already; there is nothing to write.')).toBeInTheDocument()
    expect(record()).toBeDisabled()
  })

  it('holds the category while it is being written', async () => {
    onWrite(() => new Promise(() => {}))
    show()
    await planned()
    await userEvent.click(record())
    await screen.findByRole('button', { name: 'Recording…' })
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled()
  })

  it('keeps the chosen category in view when the categories cannot be read again', async () => {
    show()
    await planned()
    answers.ListExpenseCategories = () => refusal('internal', 'no categories today', 500)
    await act(async () => { await client.refetchQueries({ queryKey: ['expense-categories'] }) })
    // The page hears of it a moment later.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(client.getQueryState(['expense-categories'])?.status).toBe('error')
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Food')
    expect(screen.queryByText(/^Categories unavailable/)).toBeNull()
  })

  it('waits for the list to be read again before it may write', async () => {
    show()
    await list()
    const read = answers.ListSwapCandidates as (b: unknown) => unknown
    let arrive = () => {}
    answers.ListSwapCandidates = (b: unknown) =>
      new Promise((resolve) => { arrive = () => resolve(new Response(JSON.stringify(read(b)))) })
    await openSpending()
    await choose('Food')
    await waitFor(() => expect(requests('ClassifyOutflows')).toHaveLength(1))
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(record()).toBeDisabled()
    await act(async () => arrive())
    await waitFor(() => expect(record()).toBeEnabled())
  })

  it('writes nothing while it is not known whether it was answered', async () => {
    show()
    await list()
    answers.ListSwapCandidates = () => refusal('internal', 'the ledger is down', 500)
    await openSpending()
    await choose('Food')
    expect(await screen.findByText('Cannot record: the ledger is down')).toBeInTheDocument()
    expect(record()).toBeDisabled()
  })

  it('cannot be told to write twice', async () => {
    onWrite(() => new Promise(() => {}))
    show()
    await planned()
    await userEvent.dblClick(record())
    expect(await screen.findByRole('button', { name: 'Recording…' })).toBeDisabled()
    expect(requests('ClassifyOutflows').filter((b) => b.dryRun === false)).toHaveLength(1)
  })

  it('drops the reason of a refusal with the category it was about', async () => {
    onWrite(() => refusal('failed_precondition', 'an account cannot be read'))
    show()
    await planned()
    await userEvent.click(record())
    await screen.findByText('Cannot record: an account cannot be read')
    await choose('Housing')
    await waitFor(() => expect(screen.queryByText(/^Cannot record/)).toBeNull())
  })

  it('says so when the backend takes it for an own transfer', async () => {
    answers.ClassifyOutflows = (b: ClassifyBody) => {
      if (b.dryRun === false) confirmed = true
      return { dryRun: b.dryRun, changed: 1, items: [{ eventId: 'out-1', kind: 'EXPENSE_KIND_OWN_TRANSFER' }], warnings: ['an account cannot be read'] }
    }
    show()
    const dialog = await planned()
    expect(dialog.getByRole('group', { name: 'Plan' })).toHaveTextContent(/^It went to an address of your own, so it will be recorded as your own transfer and not as spending\./)
    expect(screen.getByText('an account cannot be read')).toBeInTheDocument()
    await userEvent.click(record())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Recorded: 300 AAA is your own transfer.'))
  })

  it('can be said of one whose arrival is gone, and tells that spending will rise', async () => {
    answers.ListSwapCandidates = { searchEnabled: true, valueDecimals: 2, candidates: [{ outflow: OUT, arrivalLost: true }] }
    show()
    const dialog = await planned()
    expect(dialog.getByRole('group', { name: 'Plan' })).toHaveTextContent('Spending that counts this account will rise by $300.00.')
  })

  it.each([
    ['cannot be read', () => refusal('internal', 'no categories today', 500), 'Categories unavailable: no categories today'],
    ['are none', () => ({}), 'There is no category to record it under.'],
  ])('says so when the categories %s', async (_, answer, text) => {
    answers.ListExpenseCategories = answer
    show()
    await openSpending()
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(record()).toBeDisabled()
  })

  it('gives the focus back to its button when nothing was written', async () => {
    show()
    await openSpending()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^It was spending: 300 AAA/ })).toHaveFocus())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

// The pair is the only one in the list, so the list goes with it.
describe('closing the dialog over a write that went through', () => {
  const ANSWERS = [
    { answer: 'a swap', open: /^Check 300 AAA/, method: 'ConfirmSwap', yes: 'Yes, my own swap' },
    { answer: 'spending', open: /^It was spending: 300 AAA/, method: 'ClassifyOutflows', yes: 'Yes, it was spending' },
  ]
  async function press({ open, method, yes }: (typeof ANSWERS)[number], write: () => unknown) {
    const plan = answers[method] as (b: { dryRun?: boolean }) => unknown
    answers[method] = (b: { dryRun?: boolean }) => (b.dryRun === false ? write() : plan(b))
    show()
    await userEvent.click((await list()).getByRole('button', { name: open }))
    if (method === 'ClassifyOutflows') {
      ;(await screen.findByRole('combobox', { name: 'Category' })).focus()
      await userEvent.keyboard('{Enter}')
      await userEvent.click(await screen.findByRole('option', { name: 'Food' }))
    }
    await waitFor(() => expect(screen.getByRole('button', { name: yes })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: yes }))
  }
  async function expectSaid() {
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('300 AAA is no longer among the possible swaps.'))
    expect(screen.queryByRole('list', { name: 'Possible swaps' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Possible swaps' })).toHaveFocus())
  }

  it.each(ANSWERS)('says so and keeps the focus when the answer was lost: $answer', async (a) => {
    await press(a, () => { confirmed = true; return refusal('unavailable', 'gateway timeout', 504) })
    // Nothing on the page speaks of swaps any more but this section.
    await waitFor(() => expect(screen.queryByText(/may be swaps/)).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await expectSaid()
  })

  it.each(ANSWERS)('says so and keeps the focus when closed during the write: $answer', async (a) => {
    let arrive = () => {}
    await press(a, () => new Promise((resolve) => {
      arrive = () => {
        confirmed = true
        resolve(new Response(JSON.stringify({ dryRun: false, items: [{ eventId: 'out-1', kind: 'EXPENSE_KIND_SPEND', categoryId: 'c-food' }] })))
      }
    }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: a.open })).toHaveFocus())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    await act(async () => arrive())
    await expectSaid()
  })

  it('does not say it when the list cannot be read', async () => {
    await press(ANSWERS[0], () => { confirmed = true; return refusal('unavailable', 'gateway timeout', 504) })
    await waitFor(() => expect(screen.queryByText(/may be swaps/)).toBeNull())
    await waitFor(() => expect(screen.queryByText('298.5 BBB', { exact: false, selector: 'li p' })).toBeNull())
    answers.ListSwapCandidates = () => refusal('internal', 'the ledger is down', 500)
    await act(async () => { await client.refetchQueries({ queryKey: ['cashflow', 'swaps'] }) })
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Possible swaps unavailable: the ledger is down')).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('does not say it of a pair that is only outside the period now shown', async () => {
    const old = { ...PAIR, outflow: { ...OUT, executedAt: '2025-03-04T10:00:00Z' } }
    answers.ListSwapCandidates = ({ from }: { from: string }) => ({
      searchEnabled: true, valueDecimals: 2, candidates: from <= '2025-03-04' ? [old] : [],
    })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Previous year' }))
    await userEvent.click(screen.getByRole('button', { name: 'Previous year' }))
    await userEvent.click((await list()).getByRole('button', { name: /^Check 300 AAA/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next year' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next year' }))
    await screen.findByText(/^None left the accounts you own/)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
