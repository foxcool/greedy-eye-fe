import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { HeldAsset } from '@/hooks/use-held-assets'
import { MineTab } from './mine-tab'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))

const row: HeldAsset = {
  assetId: 'a-1',
  symbol: 'PAPR',
  name: 'Paper',
  quantity: 0,
  positions: 1,
  excludedPositions: 0,
  outOfTotalsPositions: 1,
  outOfTotalsPortfolios: ['Paper model'],
  state: 'excluded',
  accounts: [],
  chains: [],
  unpriced: false,
}

// A position kept out only by its portfolio is not "excluded": nothing about
// the asset or the position put it there, and the tag must say where it sits.
describe('MineTab state tag', () => {
  it('names the portfolio kept out of totals instead of calling the row excluded', () => {
    render(<MineTab rows={[row]} isValuing={false} />)
    fireEvent.click(screen.getByRole('radio', { name: /^All/ }))

    const tag = screen.getByText('not in totals')
    expect(tag).toHaveAttribute('title', expect.stringContaining('Paper model'))
    expect(screen.queryByText('excluded')).not.toBeInTheDocument()
  })
})

// Two facts about two parts of one row: what is left out, and what of the rest
// has no price. Neither may hide the other.
describe('MineTab row both partly excluded and without a price', () => {
  const both: HeldAsset = {
    ...row, symbol: 'BOTH', quantity: 2, positions: 3, excludedPositions: 1, outOfTotalsPositions: 0,
    outOfTotalsPortfolios: [], state: 'partial', value: 10, percentage: 1, partlyUnpriced: true,
  }

  it('names both reasons', () => {
    render(<MineTab rows={[both]} isValuing={false} />)
    expect(screen.getByText('partly excluded')).toHaveAttribute('title', '1 of 3 positions are excluded.')
    expect(screen.getByText('partly unpriced')).toBeInTheDocument()
  })

  it('does not speak of a value when nothing of the rest has a price', () => {
    const none = { ...both, value: undefined, percentage: undefined, partlyUnpriced: false, unpriced: true }
    render(<MineTab rows={[none]} isValuing={false} />)
    expect(screen.getByText('partly excluded')).toHaveAttribute('title', '1 of 3 positions are excluded.')
    expect(screen.getByText('unpriced')).toBeInTheDocument()
  })

  it('is found by the Unpriced filter, as is a counted row partly without a price', () => {
    const counted = { ...both, assetId: 'a-2', symbol: 'PART', excludedPositions: 0, state: 'counted' as const }
    const priced = { ...counted, assetId: 'a-3', symbol: 'FULL', partlyUnpriced: false }
    render(<MineTab rows={[both, counted, priced, row]} isValuing={false} />)
    const pill = screen.getByRole('radio', { name: /^Unpriced/ })
    expect(pill).toHaveTextContent('2')
    fireEvent.click(pill)
    expect(screen.getByText('BOTH')).toBeInTheDocument()
    expect(screen.getByText('PART')).toBeInTheDocument()
    expect(screen.queryByText('FULL')).toBeNull()
    expect(screen.queryByText('PAPR')).toBeNull()
  })
})

// The filter counts every row whose state is not "counted", including positions
// kept out only by their portfolio. Its label must not name just one reason.
describe('MineTab filters', () => {
  it('labels the out-of-total filter as Not in total rather than Excluded', () => {
    render(<MineTab rows={[row]} isValuing={false} />)

    expect(screen.getByRole('radio', { name: /^Not in total/ })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /^Excluded/ })).not.toBeInTheDocument()
  })
})
