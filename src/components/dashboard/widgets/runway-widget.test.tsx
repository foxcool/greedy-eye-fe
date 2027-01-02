import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { GetRunwayResponse, RunwayMonths, RunwayStatus } from '@/lib/api/backend-types'
import { demoRunway } from '@/lib/mocks/runway'
import { RunwayCard, RunwayWidget } from './runway-widget'

const mode = vi.hoisted(() => ({ DEMO_MODE: false, USE_BACKEND: true }))
vi.mock('@/lib/config/data-source', () => mode)

const known = (months: string): RunwayMonths => ({ status: 'RUNWAY_STATUS_KNOWN', months })

// Invented figures. The three lengths differ so that a mixed-up one shows.
const base: GetRunwayResponse = {
  valueDecimals: 2,
  months: known('12.5'),
  monthsWithoutIncome: known('10.0'),
  stableMonths: known('4.2'),
  totalValue: '3100000',
  liquidValue: '2000000',
  lockedValue: '700000',
  unflaggedValue: '400000',
  liquidStableValue: '840000',
  liquidStableShare: '0.4200',
  monthlyIncomeValue: '40000',
  incomeNetValue: '480000',
  incomeFrom: '2025-03-01T00:00:00Z',
  incomeTo: '2026-03-01T00:00:00Z',
  burn: {
    valueDecimals: 2,
    source: 'BURN_SOURCE_OBSERVED',
    monthlyValue: '200000',
    observedMonthlyValue: '200000',
    coveredMonths: 4,
  },
  coverage: { pricedCount: 9, pricesAsOf: '2026-03-10T12:00:00Z', amountsAsOf: '2026-03-08T12:00:00Z' },
}

function show(data: Partial<GetRunwayResponse> = {}) {
  render(<RunwayCard title="Runway" data={{ ...base, ...data }} />)
}
const part = (name: 'main' | 'within' | 'burn' | 'formula' | 'footer') => screen.getByTestId(`runway-${name}`)
const expand = () => fireEvent.click(screen.getByRole('button', { name: 'Show the formula' }))

describe('the number', () => {
  it('shows each of the three lengths in its own place', () => {
    show()
    expect(part('main')).toHaveTextContent('12.5 months')
    expect(screen.getByText('stable only: 4.2 months')).toBeInTheDocument()
    expect(screen.getByText('without income: 10.0 months')).toBeInTheDocument()
  })

  it('reads the status of each length on its own', () => {
    show({
      stableMonths: { status: 'RUNWAY_STATUS_UNPRICED' },
      monthsWithoutIncome: { status: 'RUNWAY_STATUS_BEYOND_HORIZON' },
    })
    expect(part('main')).toHaveTextContent('12.5 months')
    expect(screen.getByText('stable only: No price for any stable holding')).toBeInTheDocument()
    expect(screen.getByText('without income: Too long to state')).toBeInTheDocument()
  })

  it('shows the terms of the formula once expanded', () => {
    show()
    expect(screen.queryByTestId('runway-formula')).toBeNull()
    expand()
    expect(part('formula')).toHaveTextContent('liquid / (burn − income)')
    expect(part('formula')).toHaveTextContent('Liquid$20,000.00')
    expect(part('formula')).toHaveTextContent('Burn a month, observed$2,000.00')
    expect(part('formula')).toHaveTextContent('Income a month$400.00')
  })

  it('names what is incomplete about each term', () => {
    show({
      unvaluedIncomeEvents: 3,
      coverage: { pricedCount: 9, unpricedCount: 2, staleCount: 1 },
      burn: {
        ...base.burn,
        observedUnclassifiedValue: '50000',
        observedUnclassifiedShare: '0.2500',
        observedParEvents: 6,
        observedParValue: '30000',
        months: [{ month: '2026-01-01T00:00:00Z', gaps: ['history read only up to 2026-01-12'] }],
        unvalued: [{ symbol: 'AAA', events: 2 }, { symbol: 'BBB', events: 1 }],
        unread: [{ accountName: 'Cold', chain: 'eth', reason: 'no reader' }],
        warnings: ['a swap may read as spending'],
      },
    })
    expand()
    for (const text of [
      '2 holdings without a price',
      '1 holding valued at an old quote',
      '4 of the last 6 months are covered',
      'Jan 2026 left out: history read only up to 2026-01-12',
      '$500.00 (25.0%) is unclassified',
      '$300.00 rests on stablecoins valued at par',
      '3 outflows without a value, not included (AAA, BBB)',
      'Not read: Cold on eth, no reader',
      'a swap may read as spending',
      // The end of the period is exclusive.
      '$4,800.00 net from Mar 2025 to Feb 2026',
      '3 events not fully valued',
    ]) {
      expect(part('formula')).toHaveTextContent(text)
    }
  })

  it('keeps every digit of an amount a float cannot hold', () => {
    show({ valueDecimals: 18, liquidValue: '9007199254740993120000000000000000' })
    expand()
    expect(part('formula')).toHaveTextContent('$9,007,199,254,740,993.12')
  })

  it('shows a dash for an amount that did not come, not a zero', () => {
    show({ liquidValue: undefined })
    expand()
    expect(part('formula')).toHaveTextContent('Liquid—')
  })
})

describe('the burn source', () => {
  it('marks an observed burn', () => {
    show()
    expect(within(part('burn')).getByText('observed')).toBeInTheDocument()
    expect(part('burn')).toHaveTextContent('burn: $2,000.00 a month')
  })
})

describe('burn unknown', () => {
  const unknown: RunwayMonths = { status: 'RUNWAY_STATUS_BURN_UNKNOWN' }
  const lengths = { months: unknown, monthsWithoutIncome: unknown, stableMonths: unknown }

  it('says what is missing and keeps the known terms in view', () => {
    show({
      ...lengths,
      burn: { valueDecimals: 2, source: 'BURN_SOURCE_UNKNOWN', observedUnknownReason: 'only 2 of the last 6 complete months are covered', coveredMonths: 2 },
    })
    expect(part('main')).toHaveTextContent('Burn unknown')
    expect(part('main')).not.toHaveTextContent(/by hand/i)
    expect(part('main')).toHaveTextContent('only 2 of the last 6 complete months are covered')
    // Without a click.
    expect(part('formula')).toHaveTextContent('Liquid$20,000.00')
    expect(part('formula')).toHaveTextContent('Income a month$400.00')
    expect(part('formula')).toHaveTextContent('Burn a month, unknown—')
    expect(screen.queryByText(/\d months$/)).toBeNull()
  })
})

describe('if budgets are kept', () => {
  const withinBudgets = { months: known('19.7'), monthlyValue: '140000', unbudgetedValue: '20000', notes: ['a note on budgets'] }

  it('stands beside the number by what is spent, with its own terms', () => {
    show({ withinBudgets })
    expect(part('main')).toHaveTextContent('By what is spent12.5 months')
    expect(part('within')).toHaveTextContent('If budgets are kept19.7 months')
    expect(part('within')).toHaveTextContent('$1,400.00 a month')
    expect(part('within')).toHaveTextContent('$200.00 of it without a budget')
    expect(screen.getByText('a note on budgets')).toBeInTheDocument()
    expect(screen.getAllByText(/By what is spent|If budgets are kept/)).toHaveLength(2)
  })

  it('is not there when the server sent none', () => {
    show()
    expect(screen.queryByTestId('runway-within')).toBeNull()
    expect(part('main')).not.toHaveTextContent('By what is spent')
  })

  it('says why it is not known, and no number', () => {
    show({ withinBudgets: { months: { status: 'RUNWAY_STATUS_BURN_UNKNOWN' }, notes: ['what is spent without a budget is not known'] } })
    expect(part('main')).toHaveTextContent('12.5 months')
    expect(part('within')).toHaveTextContent('Burn unknown')
    expect(screen.getByText('what is spent without a budget is not known')).toBeInTheDocument()
    expect(part('within').textContent).not.toMatch(/\d|—/)
  })

  it('has no line for nothing spent outside budgets', () => {
    show({ withinBudgets: { ...withinBudgets, unbudgetedValue: '0' } })
    expect(part('within')).not.toHaveTextContent('without a budget')
  })
})

describe('the remaining statuses', () => {
  it('says income covers spending and still shows the months without income', () => {
    show({ months: { status: 'RUNWAY_STATUS_INCOME_COVERS' } })
    expect(part('main')).toHaveTextContent('Income covers spending')
    expect(screen.getByText('without income: 10.0 months')).toBeInTheDocument()
  })

  it.each<[string, RunwayMonths | undefined, string]>([
    ['zero burn', { status: 'RUNWAY_STATUS_ZERO_BURN' }, 'Burn is zero'],
    ['unpriced', { status: 'RUNWAY_STATUS_UNPRICED' }, 'No price for any liquid holding'],
    ['beyond the horizon', { status: 'RUNWAY_STATUS_BEYOND_HORIZON' }, 'Too long to state'],
    ['a future status', { status: 'RUNWAY_STATUS_FROZEN' as RunwayStatus }, 'does not know: RUNWAY_STATUS_FROZEN'],
    ['no status', undefined, 'The backend gave no reason'],
    ['known without a number', { status: 'RUNWAY_STATUS_KNOWN' }, 'sent no number'],
  ])('%s says its reason and no number', (_name, months, reason) => {
    show({ months })
    expect(part('main')).toHaveTextContent(reason)
    expect(part('main').textContent).not.toMatch(/\d|∞|infinity|NaN|undefined/i)
  })

  it('does not show a number that came with another status', () => {
    show({ months: { status: 'RUNWAY_STATUS_ZERO_BURN', months: '0.0' } })
    expect(part('main')).not.toHaveTextContent('0.0')
  })
})

describe('the footer', () => {
  it('names what the number leaves out', () => {
    show({
      excludedCount: 3,
      excludedValue: '12300',
      unvaluedIncomeEvents: 4,
      coverage: { ...base.coverage, unpricedCount: 7, unpriced: [{ symbol: 'AAA' }, { symbol: 'BBB' }] },
      notes: ['a note from the backend'],
    })
    for (const text of [
      'Not counted, of the $31,000.00 you keep in your runway:',
      'Locked: $7,000.00',
      'Unflagged: $4,000.00',
      'Excluded: 3 holdings, $123.00',
      'Unpriced: 7 holdings (AAA, BBB and 5 more)',
      'Income without a price: 4 events',
      `Oldest price: ${new Date('2026-03-10T12:00:00Z').toLocaleString()}`,
      `Oldest synced amount: ${new Date('2026-03-08T12:00:00Z').toLocaleString()}`,
      'a note from the backend',
    ]) {
      expect(part('footer')).toHaveTextContent(text)
    }
  })

  it('leaves out the lines with nothing to report', () => {
    show()
    expect(part('footer')).not.toHaveTextContent(/Excluded|Unpriced|Income without/)
  })

  it('says so when no amount comes from a sync', () => {
    show({ coverage: { pricedCount: 2 } })
    expect(part('footer')).toHaveTextContent('No amount here comes from a sync')
  })
})

describe('the request', () => {
  function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
    render(
      <QueryClientProvider client={client}>
        <RunwayWidget title="Runway" instance={{ id: 'r', type: 'runway', params: {}, order: 0, size: 'm' }} />
      </QueryClientProvider>
    )
  }
  const answer = (status: number, body: unknown) =>
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(body), { status }))

  it('asks GetRunway in the currency the tile prints', async () => {
    answer(200, base)
    mount()
    expect(await screen.findByText('12.5 months')).toBeInTheDocument()
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(String(url)).toMatch(/\/eye\.v1\.AnalyticsService\/GetRunway$/)
    expect(JSON.parse(String(init?.body))).toEqual({ quoteAssetId: 'usd' })
  })

  it('asks again on return to the dashboard, however fresh the last answer', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(['runway'], base)
    answer(200, { ...base, months: known('11.1') })
    mount(client)
    expect(await screen.findByText('11.1 months')).toBeInTheDocument()
  })

  it('shows a failure as an error', async () => {
    answer(412, { message: 'the stored burn setting cannot be read' })
    mount()
    expect(await screen.findByRole('alert')).toHaveTextContent('Runway unavailable: the stored burn setting cannot be read')
    expect(screen.queryByTestId('runway-main')).toBeNull()
  })

  it('shows a failed refresh as an error even with an earlier answer at hand', () => {
    render(<RunwayCard title="Runway" data={base} error="HTTP 503" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Runway unavailable: HTTP 503')
    expect(screen.queryByTestId('runway-main')).toBeNull()
  })
})

describe('the demo data', () => {
  it('is marked as demo', () => {
    mode.DEMO_MODE = true
    try {
      show()
      expect(screen.getByText('Demo data')).toBeInTheDocument()
    } finally {
      mode.DEMO_MODE = false
    }
  })

  it('adds up the way the backend would compute it', () => {
    const d = demoRunway
    const [liquid, burn, income, stable] = [d.liquidValue, d.burn?.monthlyValue, d.monthlyIncomeValue, d.liquidStableValue].map(Number)
    const months = (sum: number, perMonth: number) => (Math.floor((sum * 10) / perMonth) / 10).toFixed(1)
    expect(d.months?.months).toBe(months(liquid, burn - income))
    expect(d.monthsWithoutIncome?.months).toBe(months(liquid, burn))
    expect(d.stableMonths?.months).toBe(months(stable, burn))
    expect(Number(d.totalValue)).toBe(liquid + Number(d.lockedValue) + Number(d.unflaggedValue))
    expect(Number(d.incomeNetValue)).toBe(income * 12)
    expect(d.withinBudgets?.months?.months).toBe(months(liquid, Number(d.withinBudgets?.monthlyValue) - income))
  })
})

describe('spending that may be swaps', () => {
  it('is one line beside the burn, leading to the list', () => {
    show({ burn: { ...base.burn, possibleSwaps: { events: 2, value: '60000' }, observedPossibleSwapValue: '12000' } })
    expect(part('burn')).toHaveTextContent('$120.00 of it may be swaps. See the list')
    expect(screen.getByRole('link', { name: 'See the list' })).toHaveAttribute('href', '/cashflow#possible-swaps')
  })

  it('is not mentioned when there is none', () => {
    show({ burn: { ...base.burn, possibleSwaps: { value: '0' }, observedPossibleSwapValue: '0' } })
    expect(part('burn')).not.toHaveTextContent('swap')
  })
})
