import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ExcludedHoldingsLine } from './excluded-holdings-line'

describe('ExcludedHoldingsLine', () => {
  it('says how many positions and how much the total leaves out, and links to the quarantine', () => {
    render(<ExcludedHoldingsLine excluded={{ count: 3, value: 1234.5 }} />)

    const link = screen.getByRole('link', { name: '3 positions, $1,235 excluded' })
    expect(link).toHaveAttribute('href', '/assets?tab=review')
  })

  it('uses the singular for one position', () => {
    render(<ExcludedHoldingsLine excluded={{ count: 1, value: 10 }} />)
    expect(screen.getByRole('link', { name: '1 position, $10 excluded' })).toBeInTheDocument()
  })

  it('renders nothing when nothing is excluded', () => {
    const { container } = render(<ExcludedHoldingsLine excluded={{ count: 0, value: 0 }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing when the backend reported no exclusions', () => {
    const { container } = render(<ExcludedHoldingsLine excluded={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })
})
