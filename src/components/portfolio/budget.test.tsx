import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BudgetSettings } from '@/app/(dashboard)/portfolios/[id]/components/budget-settings'
import type { Portfolio } from '@/lib/api/backend-types'
import { BudgetBar } from './budget-bar'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))

// Invented figures. The month is April 2026, half of it gone.
const bare: Portfolio = { id: 'p', userId: 'me', name: 'Cushion', createdAt: '', updatedAt: '', marks: {} }
const budgeted: Portfolio = { ...bare, budgetAmount: '2000', budgetCurrencyAssetId: 'usd-id' }
const VIEW = 'PORTFOLIO_ACCESS_LEVEL_VIEW'
const EDIT = 'PORTFOLIO_ACCESS_LEVEL_EDIT'

let answers: Record<string, unknown>
let sent: { method: string; body: Record<string, unknown> }[]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-04-16T00:00:00Z') })
  sent = []
  answers = {
    GetAsset: { id: 'usd-id', symbol: 'USD', name: 'US dollar' },
    GetSpendingReport: { valueDecimals: 2, value: '154000', oneOffValue: '30000', unclassifiedValue: '12000' },
  }
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const method = String(input).split('/').pop()!
    sent.push({ method, body: JSON.parse(String(init?.body ?? '{}')) })
    const answer = answers[method]
    if (answer instanceof Response) return answer.clone()
    return new Response(JSON.stringify(answer ?? {}))
  })
})
afterEach(() => vi.useRealTimers())

const requests = (method: string) => sent.filter((s) => s.method === method).map((s) => s.body)
let client: QueryClient
function show(ui: React.ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe('the bar', () => {
  const bar = () => within(screen.getByRole('region', { name: 'Budget' }))

  it('shows the share, the rest in words and what is outside', async () => {
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByText('$1,240.00 of $2,000.00 spent, $760.00 left')).toBeInTheDocument()
    expect(bar().getByText('62%')).toBeInTheDocument()
    expect(bar().getByRole('meter')).toHaveAttribute('aria-valuenow', '62')
    expect(bar().getByText('today').style.left).toContain('50.0%')
    expect(bar().getByText('One-off, separate: $300.00 · Unclassified, included: $120.00')).toBeInTheDocument()
    expect(bar().queryByText(/Not all is known/)).toBeNull()
  })

  it('asks for this month of this portfolio in the currency of the budget', async () => {
    show(<BudgetBar portfolio={budgeted} />)
    await waitFor(() =>
      expect(requests('GetSpendingReport')).toEqual([
        { from: '2026-04-01T00:00:00.000Z', to: '2026-05-01T00:00:00.000Z', quoteAssetId: 'usd-id', portfolioId: 'p' },
      ])
    )
  })

  it('says what is over without an alarm', async () => {
    show(<BudgetBar portfolio={{ ...budgeted, budgetAmount: '1000' }} />)
    const line = await screen.findByText('$1,240.00 of $1,000.00 spent, $240.00 over')
    expect(bar().getByText('124%')).toBeInTheDocument()
    expect(bar().getByRole('meter')).toHaveAttribute('aria-valuenow', '100')
    expect(bar().queryByRole('alert')).toBeNull()
    expect(line.closest('section')!.innerHTML).not.toMatch(/destructive|red-|green-|ge-up|ge-down|ge-attention/)
  })

  it('draws no bar and no zero when nothing seen has a price', async () => {
    answers.GetSpendingReport = { valueDecimals: 2, value: '0', unvalued: [{ symbol: 'ETH', events: 3, priceGap: true }] }
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByText('What is spent of $2,000.00 is not known')).toBeInTheDocument()
    expect(bar().getByText('Not all is known: 3 outflows in ETH without a price near the date')).toBeInTheDocument()
    expect(bar().queryByRole('meter')).toBeNull()
    expect(bar().queryByText(/%|\$0/)).toBeNull()
  })

  it('shows zero in dollars beside a token nothing prices, named without colour', async () => {
    answers.GetSpendingReport = { valueDecimals: 2, value: '0', unvalued: [{ symbol: 'SPAM', events: 1 }] }
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByText('$0.00 of $2,000.00 spent, $2,000.00 left')).toBeInTheDocument()
    expect(bar().getByText('Not counted: 1 outflow in assets nothing prices (SPAM)')).not.toHaveClass('text-ge-attention')
    expect(bar().queryByText(/Not all is known/)).toBeNull()
  })

  it('shows zero and the warning when every account is read, and no zero when one is not', async () => {
    const quiet = { valueDecimals: 2, value: '0', warnings: ['Demo on chain: some movements are not visible'] }
    answers.GetSpendingReport = quiet
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByText('$0.00 of $2,000.00 spent, $2,000.00 left')).toBeInTheDocument()
    expect(bar().getByRole('meter')).toHaveAttribute('aria-valuenow', '0')
    expect(bar().getByText('Not all is known: Demo on chain: some movements are not visible')).toBeInTheDocument()

    answers.GetSpendingReport = { ...quiet, unread: [{ accountName: 'Demo wallet', reason: 'its transfer history has not been read' }] }
    await act(() => client.refetchQueries({ queryKey: ['cashflow'] }))
    expect(await screen.findByText('What is spent of $2,000.00 is not known')).toBeInTheDocument()
    expect(bar().queryByRole('meter')).toBeNull()
  })

  it('does not know in another currency what a token without a price is', async () => {
    answers.GetAsset = { id: 'usd-id', symbol: 'EUR' }
    answers.GetSpendingReport = { valueDecimals: 2, value: '0', unvalued: [{ symbol: 'COIN', events: 1 }] }
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByText('What is spent of 2,000.00 EUR is not known')).toBeInTheDocument()
  })

  it('moves on with the calendar when read again, though the answer is the same', async () => {
    show(<BudgetBar portfolio={budgeted} />)
    await screen.findByText('62%')
    vi.setSystemTime(new Date('2026-04-22T00:00:00Z'))
    await act(() => client.refetchQueries({ queryKey: ['cashflow'] }))
    await waitFor(() => expect(bar().getByText('today').style.left).toContain('70.0%'))
    vi.setSystemTime(new Date('2026-05-02T00:00:00Z'))
    await act(() => client.refetchQueries({ queryKey: ['cashflow'] }))
    expect(await screen.findByText('May 2026, UTC')).toBeInTheDocument()
    await waitFor(() => expect(requests('GetSpendingReport').at(-1)).toMatchObject({ from: '2026-05-01T00:00:00.000Z' }))
    await waitFor(() => expect(bar().getByText('today').style.left).toContain('3.2%'))
  })

  it('never shows a sum read in one currency as another', async () => {
    const { rerender } = show(<BudgetBar portfolio={budgeted} />)
    await screen.findByText('$1,240.00 of $2,000.00 spent, $760.00 left')
    answers.GetAsset = { id: 'eur-id', symbol: 'EUR' }
    answers.GetSpendingReport = { valueDecimals: 2, value: '50000' }
    rerender(
      <QueryClientProvider client={client}>
        <BudgetBar portfolio={{ ...budgeted, budgetCurrencyAssetId: 'eur-id' }} />
      </QueryClientProvider>
    )
    expect(await screen.findByText('500.00 EUR of 2,000.00 EUR spent, 1,500.00 EUR left')).toBeInTheDocument()
    expect(requests('GetSpendingReport').map((r) => r.quoteAssetId)).toEqual(['usd-id', 'eur-id'])
  })

  it('folds several reasons and keeps the figure', async () => {
    answers.GetSpendingReport = {
      valueDecimals: 2, value: '1000', gaps: ['history is read up to 3 April'],
      unread: [{ accountName: 'Cold', reason: 'no reader' }],
    }
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByText('Not all is known: 2 reasons')).toBeInTheDocument()
    expect(bar().getByText('history is read up to 3 April')).toBeInTheDocument()
    expect(bar().getByText('Cold: no reader')).toBeInTheDocument()
    expect(bar().getByRole('meter')).toBeInTheDocument()
  })

  it('says so when the report is refused', async () => {
    answers.GetSpendingReport = new Response(JSON.stringify({ message: 'no quotes today' }), { status: 400 })
    show(<BudgetBar portfolio={budgeted} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('What is spent could not be read: no quotes today')
    expect(bar().queryByRole('meter')).toBeNull()
  })

  it('drops the figure when reading it again fails', async () => {
    show(<BudgetBar portfolio={budgeted} />)
    await screen.findByText('62%')
    answers.GetSpendingReport = new Response(JSON.stringify({ message: 'no quotes today' }), { status: 400 })
    await act(() => client.refetchQueries({ queryKey: ['cashflow'] }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(bar().queryByText('62%')).toBeNull()
  })

  it('is not there, and asks nothing, without a budget', () => {
    show(<BudgetBar portfolio={bare} />)
    expect(screen.queryByRole('region')).toBeNull()
    expect(sent).toEqual([])
  })
})

describe('the settings', () => {
  const amount = () => screen.findByLabelText('Amount a month')
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))

  it('sets a first budget', async () => {
    show(<BudgetSettings portfolio={bare} />)
    await userEvent.type(await amount(), '2500.50')
    expect(screen.queryByRole('button', { name: 'Remove budget' })).toBeNull()
    await press('Set budget')
    await waitFor(() => expect(requests('SetBudget')).toEqual([{ portfolioId: 'p', monthlyAmount: '2500.50', currency: 'USD' }]))
  })

  it('names an unchanged currency by its id, and a new one as typed', async () => {
    show(<BudgetSettings portfolio={budgeted} />)
    const field = await amount()
    expect(field).toHaveValue('2000')
    await userEvent.clear(field)
    await userEvent.type(field, '1800')
    await press('Save budget')
    await waitFor(() => expect(requests('SetBudget')).toEqual([{ portfolioId: 'p', monthlyAmount: '1800', currency: 'usd-id' }]))
    await userEvent.clear(screen.getByLabelText('Currency'))
    await userEvent.type(screen.getByLabelText('Currency'), 'THB')
    await press('Save budget')
    await waitFor(() => expect(requests('SetBudget')[1]).toMatchObject({ currency: 'THB' }))
  })

  it('removes it by the flag alone', async () => {
    show(<BudgetSettings portfolio={{ ...budgeted, access: EDIT }} />)
    await amount()
    await press('Remove budget')
    await waitFor(() => expect(requests('SetBudget')).toEqual([{ portfolioId: 'p', remove: true }]))
  })

  it('sends nothing the backend would refuse', async () => {
    show(<BudgetSettings portfolio={bare} />)
    await userEvent.type(await amount(), '0')
    await press('Set budget')
    expect(screen.getByRole('alert')).toHaveTextContent('above zero')
    expect(await amount()).toHaveAttribute('aria-invalid', 'true')
    expect(requests('SetBudget')).toEqual([])
  })

  it('keeps what was typed when the write is refused', async () => {
    answers.SetBudget = new Response(JSON.stringify({ code: 'not_found', message: 'no such currency' }), { status: 404 })
    show(<BudgetSettings portfolio={bare} />)
    await userEvent.type(await amount(), '2500')
    await press('Set budget')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save: no such currency')
    expect(await amount()).toHaveValue('2500')
  })

  it('shows a viewer the budget and nothing to press', async () => {
    show(<BudgetSettings portfolio={{ ...budgeted, access: VIEW }} />)
    expect(await screen.findByText('$2,000.00 a month')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('is not there on a backend that knows neither budgets nor marks', () => {
    const { container } = show(<BudgetSettings portfolio={{ ...bare, marks: undefined }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
