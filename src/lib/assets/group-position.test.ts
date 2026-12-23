import { describe, expect, it } from 'vitest'
import type { Asset, GetHeatmapResponse, Holding } from '@/lib/api/backend-types'
import { sumQuantities } from '@/lib/api/backend-types'
import { formatExact, groupPosition } from './group-position'

const holding = (over: Partial<Holding>): Holding => ({
  id: 'h', amount: '0', decimals: 0, assetId: 'gold', accountId: 'acc', createdAt: '', updatedAt: '', ...over,
})
const asset = (id: string, over: Partial<Asset> = {}): Asset => ({
  id, name: id, type: 'ASSET_TYPE_CRYPTOCURRENCY', tags: [], createdAt: '', updatedAt: '', ...over,
})
const map: GetHeatmapResponse = {
  quoteAssetId: 'usd',
  nodes: [
    {
      id: 'gold', assetId: 'gold', size: 1000,
      members: [{ assetId: 'gold', size: 300 }, { assetId: 'gold-peg', size: 700 }],
    },
    { id: 'other', assetId: 'other', size: 50, members: [{ assetId: 'other', size: 50 }] },
  ],
}

describe('sumQuantities', () => {
  it('adds holdings of different decimals without losing a digit', () => {
    expect(sumQuantities([
      { amount: '1234567800000001', decimals: 8 },
      { amount: '200000000000000003', decimals: 18 },
    ])).toBe('12345678.200000010000000003')
    // 0.1 + 0.2 in floating point is 0.30000000000000004.
    expect(sumQuantities([{ amount: '1', decimals: 1 }, { amount: '20', decimals: 2 }])).toBe('0.3')
  })

  it('reads a raw amount that itself carries a fraction', () => {
    expect(sumQuantities([{ amount: '15.5', decimals: 1 }, { amount: '1', decimals: 0 }])).toBe('2.55')
  })
})

describe('groupPosition', () => {
  const both = [
    holding({ id: 'h1', amount: '100', decimals: 2 }),
    holding({ id: 'h2', assetId: 'gold-peg', amount: '2000', decimals: 3 }),
  ]

  it('takes the value of the held rows of the group from the map', () => {
    expect(groupPosition(both, [], map)).toMatchObject({ quantity: '3', value: 1000, unpriced: [] })
  })

  it('names a held row the map did not draw as unpriced, and skips a sold-out one', () => {
    const rows = [...both, holding({ id: 'h3', assetId: 'gold-iou', amount: '5' }), holding({ id: 'h4', assetId: 'gold-old', amount: '0' })]
    expect(groupPosition(rows, [], map)).toMatchObject({
      quantity: '8', value: 1000, unpriced: [{ assetId: 'gold-iou', quantity: '5' }],
    })
  })

  it('has no value, rather than zero, when nothing is priced', () => {
    expect(groupPosition([holding({ assetId: 'gold-iou', amount: '5' })], [], map).value).toBeUndefined()
  })

  it('leaves out an excluded holding', () => {
    const rows = [both[0], { ...both[1], excluded: true }]
    expect(groupPosition(rows, [], map)).toMatchObject({ quantity: '1', value: 300, holdings: 1, excluded: 1 })
  })

  it('leaves out a row whose verdict takes it out of totals before its holdings are flagged', () => {
    const assets = [asset('gold'), asset('gold-peg', { identityVerdict: 'scam' })]
    expect(groupPosition(both, assets, map)).toMatchObject({ quantity: '1', value: 300, excluded: 1 })
  })

  it('counts a suspect row, as the backend totals and the map do', () => {
    const assets = [asset('gold'), asset('gold-peg', { identityVerdict: 'suspect' })]
    expect(groupPosition(both, assets, map)).toMatchObject({ quantity: '3', value: 1000, excluded: 0 })
  })
})

describe('formatExact', () => {
  it('groups thousands in the whole part only', () => {
    expect(formatExact('1234567.0001234')).toBe('1,234,567.0001234')
    expect(formatExact('100')).toBe('100')
  })
})
