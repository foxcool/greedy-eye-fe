import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { HeatmapBreadth, GetHeatmapResponse } from '@/lib/api/backend-types'
import { BreadthStrip } from './breadth-strip'
import { HeatmapCard } from './heatmap-card'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const normal: HeatmapBreadth = {
  upCount: 5,
  pricedCount: 6,
  unpricedCount: 3,
  weightedChangePct: 1.234,
  best: { nodeId: 'n-sol', label: 'SOL', changePct: 8.1 },
  worst: { nodeId: 'n-eth', label: 'ETH', changePct: -2.5 },
}

function strip() {
  return screen.getByTestId('heatmap-breadth')
}

describe('BreadthStrip', () => {
  it('spells out the priced denominator with unpriced beside it', () => {
    render(<BreadthStrip breadth={normal} />)
    expect(strip().textContent).toContain('5 up of 6 priced')
    expect(screen.getByText('3 unpriced')).toBeInTheDocument()
    expect(screen.getByText('+1.2%')).toBeInTheDocument()
    expect(screen.getByText('SOL')).toBeInTheDocument()
    expect(screen.getByText('+8.1%')).toBeInTheDocument()
    expect(screen.getByText('ETH')).toBeInTheDocument()
    expect(screen.getByText('-2.5%')).toBeInTheDocument()
    expect(within(strip()).queryByText('stale')).toBeNull()
  })

  it('shows a dash, not +0.0%, when the weighted change is absent', () => {
    // Proto contract: weighted change and best/worst are unset when no priced
    // holding has history; zero counts are omitted from proto3 JSON.
    render(<BreadthStrip breadth={{ pricedCount: 2, noHistoryCount: 2 }} />)
    expect(strip().textContent).toContain('0 up of 2 priced')
    expect(screen.getByText('2 without history')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(strip().textContent).not.toContain('%')
    expect(screen.queryByText('Best')).toBeNull()
  })

  it('keeps a present zero weighted change as a real flat move', () => {
    render(<BreadthStrip breadth={{ ...normal, weightedChangePct: 0 }} />)
    expect(screen.getByText('+0.0%')).toBeInTheDocument()
  })

  it('flags a stale best leaf', () => {
    render(
      <BreadthStrip
        breadth={{ ...normal, staleCount: 1, best: { ...normal.best, stale: true } }}
      />
    )
    const best = screen.getByText('Best').parentElement!
    expect(within(best).getByText('stale')).toBeInTheDocument()
    const worst = screen.getByText('Worst').parentElement!
    expect(within(worst).queryByText('stale')).toBeNull()
  })
})

describe('HeatmapCard breadth', () => {
  const base: GetHeatmapResponse = {
    quoteAssetId: 'usd',
    nodes: [{ id: 'btc', label: 'BTC', assetId: 'btc', size: 1, colorValue: 1 }],
  }

  it('draws the strip under the map when the response carries breadth', () => {
    render(
      <HeatmapCard
        title="Map"
        useData={() => ({ isLoading: false, error: null, data: { ...base, breadth: normal } })}
      />
    )
    expect(strip()).toBeInTheDocument()
  })

  it('draws no strip when breadth is absent (demo data, older backend)', () => {
    render(
      <HeatmapCard title="Map" useData={() => ({ isLoading: false, error: null, data: base })} />
    )
    expect(screen.queryByTestId('heatmap-breadth')).toBeNull()
  })
})
