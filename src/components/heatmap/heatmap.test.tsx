import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { HeatTile, HeatTooltip } from './heatmap'
import { groupedMembers } from './tile-members'
import type { HeatmapNode } from '@/lib/api/backend-types'

function renderTile(props: Parameters<typeof HeatTile>[0]) {
  return render(<svg><HeatTile {...props} /></svg>)
}

describe('HeatTile', () => {
  it('draws nothing for the treemap root', () => {
    // The root spans the whole map; drawn, it put "+0.0%" in its middle.
    const { container } = renderTile({ x: 0, y: 0, width: 800, height: 400, depth: 0 })
    expect(container.querySelector('g')).toBeNull()
  })

  it('draws a tile with its symbol and change', () => {
    const { container } = renderTile({ x: 0, y: 0, width: 200, height: 100, depth: 1, label: 'BTC', colorValue: 2.1 })
    expect(container.textContent).toBe('BTC+2.1%')
  })

  it('says a dash in the neutral colour when the change is not known', () => {
    const size = { x: 0, y: 0, width: 200, height: 100, depth: 1 }
    const { container } = renderTile({ ...size, label: 'NEWX' })
    expect(container.textContent).toBe('NEWX—')
    const flat = renderTile({ ...size, label: 'USDX', colorValue: 0 }).container
    expect(container.querySelector('rect')!.getAttribute('fill')).toBe(flat.querySelector('rect')!.getAttribute('fill'))
  })
})

describe('HeatTooltip change', () => {
  const datum = { id: 'n', name: 'n', label: 'NEWX', size: 10 }

  it('says a dash without a market colour when the change is not known', () => {
    render(<HeatTooltip active payload={[{ payload: datum }]} />)
    expect(screen.getByText('—')).not.toHaveAttribute('style')
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it('still says a zero change that is known', () => {
    render(<HeatTooltip active payload={[{ payload: { ...datum, colorValue: 0 } }]} />)
    expect(screen.getByText('+0.0%')).toBeInTheDocument()
  })
})

describe('HeatTooltip members', () => {
  function renderTooltip(node: HeatmapNode) {
    const datum = {
      id: node.id, name: node.id, label: node.label ?? node.id, size: node.size ?? 0, colorValue: 1,
      assetId: node.assetId, members: groupedMembers(node),
    }
    render(<HeatTooltip active payload={[{ payload: datum }]} />)
  }
  const list = () => screen.queryByRole('list', { name: 'Linked assets shown together' })

  it('lists the members of a grouped tile with their sizes, largest first', () => {
    renderTooltip({
      id: 'gold', label: 'GLD', assetId: 'gold', size: 1000,
      members: [
        { assetId: 'gold', label: 'GLD', size: 300 },
        { assetId: 'gold-peg', label: 'xGLD', size: 700 },
      ],
    })
    const rows = within(list()!).getAllByRole('listitem').map((li) => li.textContent)
    expect(rows).toEqual(['xGLD$700', 'GLD$300'])
  })

  it('shows no list on a tile whose only member is the asset itself', () => {
    renderTooltip({ id: 'gold', label: 'GLD', assetId: 'gold', size: 300, members: [{ assetId: 'gold', label: 'GLD', size: 300 }] })
    expect(screen.getByText('GLD')).toBeInTheDocument()
    expect(list()).toBeNull()
  })

  it('lists a single member that is not the tile asset: the canonical is not held', () => {
    renderTooltip({ id: 'gold', label: 'GLD', assetId: 'gold', size: 700, members: [{ assetId: 'gold-peg', label: 'xGLD', size: 700 }] })
    expect(within(list()!).getByText('xGLD')).toBeInTheDocument()
  })

  it('tells members with one ticker apart by id', () => {
    renderTooltip({
      id: 'a', label: 'GLD', assetId: '0000-aaaaaaaa', size: 10,
      members: [
        { assetId: '0000-aaaaaaaa', label: 'GLD', size: 6 },
        { assetId: '0000-bbbbbbbb', label: 'GLD', size: 4 },
      ],
    })
    expect(within(list()!).getByText('GLD …aaaaaaaa')).toBeInTheDocument()
    expect(within(list()!).getByText('GLD …bbbbbbbb')).toBeInTheDocument()
  })
})
