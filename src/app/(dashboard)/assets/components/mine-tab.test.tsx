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

// The filter counts every row whose state is not "counted", including positions
// kept out only by their portfolio. Its label must not name just one reason.
describe('MineTab filters', () => {
  it('labels the out-of-total filter as Not in total rather than Excluded', () => {
    render(<MineTab rows={[row]} isValuing={false} />)

    expect(screen.getByRole('radio', { name: /^Not in total/ })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /^Excluded/ })).not.toBeInTheDocument()
  })
})
