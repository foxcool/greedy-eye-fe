import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { InterestRatesCard } from './interest-rates-widget'

// The widget shows what the publisher said and when it said it; a series the
// backend could not read says why instead of disappearing or showing a number.
describe('InterestRatesCard', () => {
  it('shows each rate with its publisher and the date it was set', () => {
    render(
      <InterestRatesCard
        series={[
          { series: 'fed_funds', available: true, value: '3.88', observationDate: '2026-11-19', source: 'fred' },
          { series: 'cbr_key_rate', available: true, value: '14', observationDate: '2026-11-20', source: 'cbr' },
        ]}
      />
    )
    expect(screen.getByText('US Fed funds rate')).toBeInTheDocument()
    expect(screen.getByText('3.88%')).toBeInTheDocument()
    expect(screen.getByText('FRED, as of 2026-11-19')).toBeInTheDocument()
    expect(screen.getByText('Bank of Russia key rate')).toBeInTheDocument()
    expect(screen.getByText('14%')).toBeInTheDocument()
  })

  it('names why a series is unavailable and shows no number for it', () => {
    render(
      <InterestRatesCard
        series={[{ series: 'fed_funds', available: false, unavailableReason: 'no FRED key configured', source: 'fred' }]}
      />
    )
    expect(screen.getByText('FRED: no FRED key configured')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByText(/%$/)).toBeNull()
  })

  it('marks a rate whose publisher did not answer the latest read, and only that one', () => {
    const rate = { available: true, observationDate: '2026-11-19', readAt: '2026-11-20T08:00:00Z' }
    render(
      <InterestRatesCard
        series={[
          { ...rate, series: 'fed_funds', value: '3.88', refreshFailed: true },
          { ...rate, series: 'cbr_key_rate', value: '14' },
        ]}
      />
    )
    const [fed, cbr] = screen.getAllByRole('listitem')
    expect(fed).toHaveTextContent('3.88%')
    expect(fed).toHaveTextContent('last known read 2026-11-20')
    expect(cbr).not.toHaveTextContent('last known')
  })

  it('shows a series it has no label for under its id', () => {
    render(<InterestRatesCard series={[{ series: 'ecb_deposit', available: true, value: '2', observationDate: '2026-11-01', source: 'ecb' }]} />)
    expect(screen.getByText('ecb_deposit')).toBeInTheDocument()
  })

  it('says the call failed rather than showing an empty card', () => {
    render(<InterestRatesCard series={[]} error="HTTP 503" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Rates unavailable: HTTP 503')
  })
})
