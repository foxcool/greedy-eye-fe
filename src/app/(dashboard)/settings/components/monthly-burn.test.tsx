import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RunwayWidget } from '@/components/dashboard/widgets/runway-widget'
import type { GetBurnResponse } from '@/lib/api/backend-types'
import type { WidgetInstance } from '@/lib/config/dashboard-widgets'
import { MonthlyBurn } from './monthly-burn'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))

const observed: GetBurnResponse = {
  valueDecimals: 2,
  source: 'BURN_SOURCE_OBSERVED',
  monthlyValue: '215000',
  observedMonthlyValue: '215000',
  coveredMonths: 5,
}

// The backend in miniature: it keeps burn.v1 as text and answers both reads
// from it. USD converts one to one; anything else has no rate.
let stored: string | undefined
let writes: unknown[]
let refuse: Record<string, string>

function burn(): GetBurnResponse {
  const set = stored ? JSON.parse(stored) : {}
  if (!set.monthly_amount) return observed
  const manual = { ...observed, manualAmount: set.monthly_amount, manualCurrency: set.currency }
  if (set.currency !== 'USD') {
    const manualUnknownReason = `currency ${set.currency} is not in the catalogue`
    return { ...manual, source: 'BURN_SOURCE_UNKNOWN', monthlyValue: undefined, manualUnknownReason }
  }
  const value = String(Number(set.monthly_amount) * 100)
  return { ...manual, source: 'BURN_SOURCE_MANUAL', monthlyValue: value, manualMonthlyValue: value }
}

beforeEach(() => {
  stored = undefined
  writes = []
  refuse = {}
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const method = String(input).split('/').pop()!
    const body = JSON.parse(String(init?.body ?? '{}'))
    if (refuse[method]) {
      return new Response(JSON.stringify({ code: 'invalid_argument', message: refuse[method] }), { status: 400 })
    }
    if (method === 'SetSetting') {
      writes.push({ key: body.key, value: JSON.parse(body.value) })
      stored = body.value
      return new Response('{}')
    }
    if (method === 'GetBurn') return new Response(JSON.stringify(burn()))
    if (method === 'GetRunway') return new Response(JSON.stringify({ valueDecimals: 2, burn: burn() }))
    throw new Error(`unexpected ${method}`)
  })
})

async function show(extra?: React.ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MonthlyBurn />
      {extra}
    </QueryClientProvider>
  )
  await waitFor(() => expect(screen.getByLabelText('Amount a month')).toBeEnabled())
}
const row = (name: string) => within(screen.getByText(name, { selector: 'dt' }).parentElement!)
const amount = () => screen.getByLabelText('Amount a month')
const save = () => userEvent.click(screen.getByRole('button', { name: 'Set by hand' }))

describe('MonthlyBurn', () => {
  it('says the observed figure is worked out for you and a set one replaces it', async () => {
    await show()
    expect(screen.getByText(/The observed figure is worked out for you/)).toHaveTextContent(
      'A figure set by hand replaces it until you clear it.'
    )
    expect(row('Observed').getByText('$2,150.00 a month')).toBeInTheDocument()
    expect(row('Observed').getByText('Worked out for you, 5 of the last 6 months covered')).toBeInTheDocument()
    expect(row('Observed').getByText('in use')).toBeInTheDocument()
    expect(row('Set by hand').getByText('Not set')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Clear/ })).toBeNull()
  })

  it('sets the figure as typed, keeps the observed one in view, and the runway tile follows', async () => {
    await show(<RunwayWidget title="Runway" instance={{ id: 'runway', type: 'runway' } as WidgetInstance} />)
    expect(await screen.findByTestId('runway-burn')).toHaveTextContent('burn: $2,150.00 a month observed')

    await userEvent.type(amount(), ' 2400.50 ')
    await save()

    await waitFor(() => expect(row('Set by hand').getByText('in use')).toBeInTheDocument())
    // Text, not a number: the backend refuses a number.
    expect(writes).toEqual([{ key: 'burn.v1', value: { monthly_amount: '2400.50', currency: 'USD' } }])
    expect(row('Set by hand').getByText('2400.50 USD a month')).toBeInTheDocument()
    expect(row('Set by hand').queryByText(/today's rate/)).toBeNull()
    expect(row('Observed').getByText('$2,150.00 a month')).toBeInTheDocument()
    expect(row('Observed').queryByText('in use')).toBeNull()
    await waitFor(() =>
      expect(screen.getByTestId('runway-burn')).toHaveTextContent('burn: $2,400.50 a month set by hand')
    )
  })

  it('clears the figure and goes back to the observed one, on the tile too', async () => {
    stored = JSON.stringify({ monthly_amount: '2400', currency: 'USD' })
    await show(<RunwayWidget title="Runway" instance={{ id: 'runway', type: 'runway' } as WidgetInstance} />)
    expect(amount()).toHaveValue('2400')
    await userEvent.click(screen.getByRole('button', { name: 'Clear, use observed' }))

    await waitFor(() => expect(row('Observed').getByText('in use')).toBeInTheDocument())
    expect(writes).toEqual([{ key: 'burn.v1', value: {} }])
    expect(amount()).toHaveValue('')
    await waitFor(() =>
      expect(screen.getByTestId('runway-burn')).toHaveTextContent('burn: $2,150.00 a month observed')
    )
  })

  it.each([
    ['0', 'above zero'],
    ['0.00', 'above zero'],
    ['-5', 'plain number'],
    ['2,500', 'plain number'],
    ['1e3', 'plain number'],
  ])('refuses %s without a write', async (typed, message) => {
    await show()
    await userEvent.type(amount(), typed)
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(amount()).toBeInvalid()
    expect(screen.getByLabelText('Currency')).toBeValid()
    expect(writes).toEqual([])
  })

  it('refuses an empty currency without a write', async () => {
    await show()
    await userEvent.type(amount(), '2400')
    await userEvent.clear(screen.getByLabelText('Currency'))
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the currency')
    expect(screen.getByLabelText('Currency')).toBeInvalid()
    expect(screen.getByLabelText('Currency')).toHaveAccessibleDescription('Enter the currency')
    expect(amount()).toBeValid()
    expect(writes).toEqual([])
  })

  it('says why a set figure cannot be used and that the observed one does not replace it', async () => {
    stored = JSON.stringify({ monthly_amount: '2400', currency: 'QQQ' })
    await show()
    expect(row('Set by hand').getByText(/Cannot be used: currency QQQ is not in the catalogue/)).toHaveTextContent(
      'The observed figure does not stand in for it.'
    )
    expect(screen.queryByText('in use')).toBeNull()
  })

  it('shows a figure in another currency as set and converted', async () => {
    vi.mocked(fetch).mockImplementation(async () =>
      new Response(JSON.stringify({
        ...observed, source: 'BURN_SOURCE_MANUAL', monthlyValue: '240000',
        manualAmount: '80000', manualCurrency: 'THB', manualMonthlyValue: '240000',
      }))
    )
    await show()
    expect(row('Set by hand').getByText('80000 THB a month')).toBeInTheDocument()
    expect(row('Set by hand').getByText("$2,400.00 at today's rate")).toBeInTheDocument()
  })

  it('gives the reason when there is no observed figure', async () => {
    vi.mocked(fetch).mockImplementation(async () =>
      new Response(JSON.stringify({ source: 'BURN_SOURCE_UNKNOWN', observedUnknownReason: 'only 1 of 3 months is covered' }))
    )
    await show()
    expect(row('Observed').getByText('Not known')).toBeInTheDocument()
    expect(row('Observed').getByText('only 1 of 3 months is covered')).toBeInTheDocument()
  })

  it('keeps what was typed when the write is refused, and shows the reason', async () => {
    await show()
    refuse.SetSetting = 'monthly_amount is too long'
    await userEvent.type(amount(), '2400')
    await save()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save: monthly_amount is too long')
    expect(amount()).toHaveValue('2400')
  })

  it('lets a stored value the backend cannot read be cleared', async () => {
    refuse.GetBurn = 'parse burn setting: unknown field'
    await show()
    expect(screen.getByRole('alert')).toHaveTextContent('Current figures unavailable: parse burn setting')
    await userEvent.click(screen.getByRole('button', { name: 'Clear, use observed' }))
    await waitFor(() => expect(writes).toEqual([{ key: 'burn.v1', value: {} }]))
  })
})
