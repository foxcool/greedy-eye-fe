import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { GetUpcomingPayoutsResponse, PayoutPaper, UpcomingPayout } from '@/lib/api/backend-types'
import { PortfolioScopeProvider } from '@/lib/portfolio-scope'
import { PayoutsCard, PayoutsWidget } from './payouts-widget'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))

// Invented papers and amounts.
const READ = '2026-06-17T05:00:00Z'
const paper = (assetId: string, rest: Partial<PayoutPaper> = {}): PayoutPaper => ({
  assetId, symbol: assetId.toUpperCase(), name: `Demo ${assetId}`, type: 'ASSET_TYPE_STOCK', quantity: '10', readAt: READ, ...rest,
})
const dividend = (rest: Partial<UpcomingPayout> = {}): UpcomingPayout => ({
  assetId: 's1', kind: 'PAYOUT_KIND_DIVIDEND', status: 'PAYOUT_STATUS_DECLARED', date: '2026-07-10',
  dateBasis: 'PAYOUT_DATE_BASIS_PAYMENT', paymentDate: '2026-07-10', recordDate: '2026-06-30', recordDatePassed: false,
  amountPerPaper: '12.5', amountIfHeld: '125', currency: 'RUB', tax: 'PAYOUT_TAX_BEFORE', ...rest,
})
const base: GetUpcomingPayoutsResponse = {
  source: 'tinvest', fromDate: '2026-06-18', toDate: '2026-09-15', papers: [paper('s1'), paper('s2')], payouts: [dividend()],
}

const show = (data: Partial<GetUpcomingPayoutsResponse> = {}, limit = 5) =>
  render(<PayoutsCard title="Upcoming payouts" days={90} data={{ ...base, ...data }} limit={limit} />)
const rows = () => within(screen.getByRole('list', { name: 'Payouts by date' })).getAllByRole('listitem')
const totals = () =>
  within(screen.getByRole('list', { name: 'Totals by currency' })).getAllByRole('listitem').map((li) => li.textContent)
const notes = () => screen.getByRole('list', { name: 'Totals by currency' }).nextElementSibling
const unfold = () => userEvent.click(screen.getByRole('button', { name: /^Show (all|record dates)/ }))

const unknownCoupon = dividend({
  kind: 'PAYOUT_KIND_COUPON', status: 'PAYOUT_STATUS_SCHEDULED', amountIfHeld: undefined, currency: undefined, tax: 'PAYOUT_TAX_NOT_STATED',
})
const cancelled = dividend({ status: 'PAYOUT_STATUS_CANCELLED', amountIfHeld: undefined })

describe('a payout', () => {
  it('in the ordinary case is its date, paper, amount, kind and name, and leads to the paper', () => {
    show()
    expect(rows()[0].textContent).toBe('2026-07-10S1125.00 RUBDividend · Demo s1')
    expect(within(rows()[0]).getByRole('link', { name: 'S1' })).toHaveAttribute('href', '/assets/s1')
  })

  it('names its tax only when it differs from the others', () => {
    show({ payouts: [dividend(), dividend({ tax: 'PAYOUT_TAX_NOT_STATED' }), dividend({ tax: 'PAYOUT_TAX_AFTER' }), dividend(), unknownCoupon] })
    const [before, notStated, after, , unknown] = rows()
    expect(before).not.toHaveTextContent('tax')
    expect(notStated).toHaveTextContent('tax not stated')
    expect(after).toHaveTextContent('after tax')
    expect(unknown).not.toHaveTextContent('tax')
    expect(notes()).toHaveTextContent('before tax except 2 payouts')
  })

  it('says an unknown amount in words and never as a zero', () => {
    show({ payouts: [unknownCoupon] })
    expect(rows()[0]).toHaveTextContent('Coupon')
    expect(rows()[0]).toHaveTextContent('amount not known')
    expect(rows()[0]).not.toHaveTextContent('0.00')
    expect(screen.queryByRole('list', { name: 'Totals by currency' })).toBeNull()
    expect(screen.getByText('No amount is known')).toBeInTheDocument()
    expect(screen.getByText('not counted: 1 amount unknown')).toBeInTheDocument()
  })

  it('marks one not confirmed, one cancelled and one of unknown status in words', () => {
    show({ payouts: [dividend({ status: 'PAYOUT_STATUS_NOT_CONFIRMED' }), cancelled, dividend({ status: undefined })] })
    const [unconfirmed, off, unknown] = rows()
    expect(unconfirmed).toHaveTextContent('not confirmed')
    expect(off).toHaveTextContent('cancelled')
    expect(off).toHaveTextContent('not to be paid')
    expect(off).not.toHaveTextContent('RUB')
    expect(unknown).toHaveTextContent('Dividend, status not stated')
  })

  it('says that it stands at its record date when the payment date is not stated', () => {
    const undated = { date: '2026-06-10', dateBasis: 'PAYOUT_DATE_BASIS_RECORD', paymentDate: undefined, recordDate: '2026-06-10' } as const
    show({ payouts: [dividend({ ...undated, recordDatePassed: true }), dividend(undated)] })
    expect(rows()[0]).toHaveTextContent('by record date, now passed; may have been paid already')
    expect(rows()[1]).toHaveTextContent('by record date; payment date not stated')
    expect(rows()[1]).not.toHaveTextContent('paid already')
    expect(screen.getByText(/^A dividend with no payment date stated/)).toHaveTextContent('may have been paid already')
  })

  it('says when the record date or only the last day to buy has passed, and the dates when unfolded', async () => {
    show({
      payouts: [
        dividend({ recordDatePassed: true, lastBuyDate: '2026-06-29', lastBuyDatePassed: true }),
        dividend({ lastBuyDate: '2026-06-17', lastBuyDatePassed: true }),
        dividend({ lastBuyDate: '2026-06-29', lastBuyDatePassed: false }),
        dividend({ recordDate: undefined, recordDatePassed: undefined }),
      ],
    })
    expect(rows()[0]).toHaveTextContent('record date has passed')
    expect(rows()[0]).not.toHaveTextContent('last day to buy')
    expect(rows()[1]).toHaveTextContent('last day to buy has passed')
    expect(rows()[2]).not.toHaveTextContent(/passed|2026-06/)

    await unfold()
    expect(rows()[1]).toHaveTextContent('Record date 2026-06-30, last day to buy 2026-06-17')
    expect(rows()[2]).toHaveTextContent('Record date 2026-06-30')
    // A day to buy by that is still ahead would read as advice.
    expect(rows()[2]).not.toHaveTextContent('last day to buy')
    expect(rows()[3]).toHaveTextContent('Record date not stated')
  })
})

describe('the totals', () => {
  it('stand above the rows, keep currencies apart, count known amounts only and say what is left out', () => {
    show({
      payouts: [
        dividend({ amountIfHeld: '0.1' }),
        dividend({ amountIfHeld: '0.2', status: 'PAYOUT_STATUS_NOT_CONFIRMED' }),
        dividend({ amountIfHeld: '7', currency: 'USD' }),
        unknownCoupon,
        cancelled,
      ],
    })
    expect(totals()).toEqual(['0.30 RUB', '$7.00'])
    expect(notes()?.textContent).toBe(
      "at today's quantity, before tax · 0.20 RUB not confirmed · not counted: 1 amount unknown, 1 cancelled"
    )
    const position = screen.getByRole('list', { name: 'Totals by currency' }).compareDocumentPosition(rows()[0])
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('cover the rows that are folded away', async () => {
    show({ payouts: [dividend(), dividend(), dividend()] }, 2)
    expect(rows()).toHaveLength(2)
    expect(totals()).toEqual(['375.00 RUB'])
    await userEvent.click(screen.getByRole('button', { name: 'Show all 3, with record dates' }))
    expect(rows()).toHaveLength(3)
  })
})

it('says beside the totals what of them is past its record date, though its row is folded away', () => {
  const coupon = dividend({ kind: 'PAYOUT_KIND_COUPON', status: 'PAYOUT_STATUS_SCHEDULED', amountIfHeld: '1' })
  const late = { assetId: 's2', recordDate: '2026-06-10', recordDatePassed: true }
  show(
    {
      payouts: [
        coupon, coupon, coupon,
        dividend({ ...late, amountIfHeld: '5000' }),
        dividend({ ...late, amountIfHeld: '3', currency: 'USD', date: '2026-06-10', dateBasis: 'PAYOUT_DATE_BASIS_RECORD' }),
        dividend({ ...late, status: 'PAYOUT_STATUS_CANCELLED', amountIfHeld: undefined }),
      ],
    },
    3
  )
  expect(screen.queryByText('S2')).toBeNull()
  expect(totals()).toEqual(['5,003.00 RUB', '$3.00'])
  expect(notes()?.textContent).toBe(
    "at today's quantity, before tax · 5,000.00 RUB and $3.00 past the record date · not counted: 1 cancelled"
  )
})

it('does not say that a cancelled dividend may have been paid', () => {
  show({ payouts: [{ ...cancelled, date: '2026-06-10', dateBasis: 'PAYOUT_DATE_BASIS_RECORD', recordDatePassed: true }] })
  expect(rows()[0]).toHaveTextContent('by record date, now passed')
  expect(rows()[0]).not.toHaveTextContent('paid already')
})

it.each([
  ['0.0003', 'USD', '<$0.01'],
  ['0.005', 'USD', '$0.01'],
  ['0.0003', 'RUB', '0.0003 RUB'],
  ['0.000000001', 'RUB', '<0.00000001 RUB'],
])('does not show %s %s as a zero', (amountIfHeld, currency, text) => {
  show({ payouts: [dividend({ amountIfHeld, currency })] })
  expect(rows()[0]).toHaveTextContent(text)
  expect(totals()).toEqual([text])
})

it('keeps how it is counted folded', () => {
  show({ papers: [paper('b1', { type: 'ASSET_TYPE_BOND' })] })
  const how = screen.getByText('How this is counted').closest('details')!
  expect(how.open).toBe(false)
  expect(how).toHaveTextContent('goes by the quantity held on the record date')
  expect(how).toHaveTextContent('Repayments of a bond are not listed.')
})

it('keeps bond offers apart from payouts, one line for a day', () => {
  show({
    papers: [paper('b1', { type: 'ASSET_TYPE_BOND' })],
    payouts: [],
    offers: [{ assetId: 'b1', date: '2026-08-01', sourceType: 'O' }, { assetId: 'b1', date: '2026-08-01', sourceType: 'C' }],
  })
  expect(screen.getByText('No dividends or coupons from 2026-06-18 to 2026-09-15.')).toBeInTheDocument()
  const offers = screen.getByText(/^Bond offers/).closest('details')!
  expect(offers.open).toBe(false)
  expect(offers).toHaveTextContent('Bond offers, not payouts: 1, first on 2026-08-01')
  expect(within(offers).getByRole('listitem')).toHaveTextContent('2026-08-01 B1 · type O and C at the source')
})

it('names a paper by its name when its symbol is an ISIN, in rows and offers, and keeps the ISIN in the row', () => {
  show({
    papers: [paper('b1', { symbol: 'RU000A0DEMO1', name: 'Demo Issuer 01', type: 'ASSET_TYPE_BOND' })],
    payouts: [dividend({ assetId: 'b1', kind: 'PAYOUT_KIND_COUPON', status: 'PAYOUT_STATUS_SCHEDULED' })],
    offers: [{ assetId: 'b1', date: '2026-08-01' }],
  })
  expect(within(rows()[0]).getByRole('link', { name: 'Demo Issuer 01' })).toHaveAttribute('href', '/assets/b1')
  expect(rows()[0].textContent).toBe('2026-07-10Demo Issuer 01125.00 RUBCoupon · RU000A0DEMO1')
  const offers = screen.getByText(/^Bond offers/).closest('details')!
  expect(within(offers).getByRole('link', { name: 'Demo Issuer 01' })).toHaveAttribute('href', '/assets/b1')
})

it('tells offers of two papers of one name on one day apart by their codes', () => {
  const twin = (assetId: string, symbol: string) => paper(assetId, { symbol, name: 'Demo Twin BO-01', type: 'ASSET_TYPE_BOND' })
  show({
    papers: [twin('b1', 'RU000A0DEMO1'), twin('b2', 'RU000A0DEMO2')],
    offers: [{ assetId: 'b1', date: '2026-08-01', sourceType: 'O' }, { assetId: 'b2', date: '2026-08-01' }],
  })
  const offers = screen.getByText(/^Bond offers/).closest('details')!
  expect(within(offers).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    '2026-08-01 Demo Twin BO-01 (RU000A0DEMO1) · type O at the source',
    '2026-08-01 Demo Twin BO-01 (RU000A0DEMO2)',
  ])
})

it('adds nothing to a row for a name of spaces', () => {
  show({ papers: [paper('s1', { symbol: 'RU000A0DEMO1', name: '  ' })] })
  expect(within(rows()[0]).getByRole('link', { name: 'RU000A0DEMO1' })).toBeInTheDocument()
  expect(rows()[0].textContent).toBe('2026-07-10RU000A0DEMO1125.00 RUBDividend')
})

describe('papers without a current schedule', () => {
  it('are counted in one line, with the reasons and the papers inside', () => {
    show({
      papers: [
        paper('s1'),
        paper('s2', { readAt: undefined, gap: 'PAYOUT_GAP_NOT_READ_YET' }),
        paper('s3', { readAt: undefined, gap: 'PAYOUT_GAP_NOT_BOUND' }),
        paper('s4', { readAt: undefined, gap: 'PAYOUT_GAP_NOT_BOUND' }),
        paper('s5', { readAt: '2026-06-01T05:00:00Z', stale: true, gap: 'PAYOUT_GAP_NO_ACCOUNT' }),
        // Its renewal failed, but what is known is fresh.
        paper('s6', { gap: 'PAYOUT_GAP_UNREADABLE' }),
      ],
    })
    const gaps = screen.getByText('4 of 6 papers: schedule missing or old').closest('details')!
    expect(gaps.open).toBe(false)
    expect(within(gaps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'No schedule, not read yet: S2',
      'No schedule, not tied to a paper of T-Invest: S3, S4',
      'More than 7 days old, this server has no usable T-Invest account: S5 (read 2026-06-01)',
    ])
  })

  it('are called only what they are', () => {
    show({ papers: [paper('s1', { stale: true })] })
    expect(screen.getByText('1 of 1 paper: schedule old')).toBeInTheDocument()
  })

  it('are not taken for papers that pay nothing', () => {
    const unread = paper('s2', { readAt: undefined, gap: 'PAYOUT_GAP_UNKNOWN_PAPER' })
    const { unmount } = show({ payouts: [], papers: [unread] })
    expect(screen.getByText('Not known: no paper held here has a schedule.')).toBeInTheDocument()
    unmount()
    show({ payouts: [], papers: [paper('s1'), unread] })
    expect(
      screen.getByText('No dividends or coupons from 2026-06-18 to 2026-09-15 from the 1 paper with a schedule.')
    ).toBeInTheDocument()
  })
})

it('says that no papers are held', () => {
  show({ payouts: undefined, papers: undefined })
  expect(screen.getByText('No shares, funds or bonds held here.')).toBeInTheDocument()
})

it('says that the source is turned off, and not that nothing is held', () => {
  show({ payouts: undefined, papers: undefined, turnedOff: true })
  expect(screen.getByText('Payout schedules from T-Invest are turned off on this server.')).toBeInTheDocument()
  expect(screen.queryByText(/held/)).toBeNull()
})

describe('the request', () => {
  const answerWith = (answer: () => Response) =>
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).endsWith('/GetUpcomingPayouts') ? answer() : new Response('{}')
    )
  const asked = () =>
    vi.mocked(fetch).mock.calls
      .filter(([url]) => String(url).endsWith('/GetUpcomingPayouts'))
      .map(([, init]) => JSON.parse(String(init?.body)))

  beforeEach(() => vi.mocked(fetch).mockReset())

  const open = (params: Record<string, string>) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PortfolioScopeProvider portfolioId={params.portfolioId || undefined}>
          <PayoutsWidget title="Upcoming payouts" instance={{ id: 'w', type: 'payouts', params, order: 0, size: 'm' }} />
        </PortfolioScopeProvider>
      </QueryClientProvider>
    )

  it('is one, for the total and the period chosen, with a loading state before the answer', async () => {
    answerWith(() => new Response(JSON.stringify(base)))
    open({ portfolioId: '', days: '30' })
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(await screen.findByText('125.00 RUB', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByText('next 30 days')).toBeInTheDocument()
    expect(asked()).toEqual([{ days: 30 }])
  })

  it('names the portfolio chosen, and takes 90 days for a period it cannot read', async () => {
    answerWith(() => new Response(JSON.stringify(base)))
    open({ portfolioId: 'p1', days: '9999' })
    await screen.findByRole('list', { name: 'Payouts by date' })
    expect(asked()).toEqual([{ portfolioId: 'p1', days: 90 }])
  })

  it('keeps the answers of different portfolios and periods apart', async () => {
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (!String(url).endsWith('/GetUpcomingPayouts')) return new Response('{}')
      const { portfolioId, days } = JSON.parse(String(init?.body))
      const amountIfHeld = String((portfolioId ? 1000 : 2000) + days)
      return new Response(JSON.stringify({ ...base, payouts: [dividend({ amountIfHeld })] }))
    })
    const widget = (portfolioId: string, days: string) => (
      <PortfolioScopeProvider portfolioId={portfolioId || undefined}>
        <PayoutsWidget title="Upcoming payouts" instance={{ id: 'w', type: 'payouts', params: { portfolioId, days }, order: 0, size: 'm' }} />
      </PortfolioScopeProvider>
    )
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {widget('', '30')}
        {widget('p1', '30')}
        {widget('p1', '90')}
      </QueryClientProvider>
    )
    await waitFor(() => expect(screen.getAllByRole('list', { name: 'Totals by currency' })).toHaveLength(3))
    expect(screen.getAllByRole('list', { name: 'Totals by currency' }).map((l) => l.textContent)).toEqual([
      '2,030.00 RUB', '1,030.00 RUB', '1,090.00 RUB',
    ])
  })

  it('says that an older backend has no such call', async () => {
    answerWith(() => new Response('404 page not found', { status: 404 }))
    open({ portfolioId: 'p1' })
    expect(await screen.findByRole('alert')).toHaveTextContent('This backend version does not list upcoming payouts.')
  })

  it('tells a portfolio that is closed to the reader from an older backend', async () => {
    answerWith(() => new Response(JSON.stringify({ code: 'not_found', message: 'portfolio not found' }), { status: 404 }))
    open({ portfolioId: 'p1' })
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer open to you')
  })

  it('shows any other failure', async () => {
    answerWith(() => new Response(JSON.stringify({ code: 'internal', message: 'get assets: timeout' }), { status: 500 }))
    open({})
    expect(await screen.findByRole('alert')).toHaveTextContent('Payouts unavailable: get assets: timeout')
  })
})
