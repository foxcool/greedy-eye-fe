import { expect, it, vi } from 'vitest'
import { fetchMyPriceMap, fetchPortfolioPriceMap } from './price-map'

// Stands in for the backend's grouping: a linked row has a leaf of its own only
// when the request asks for split rows.
it('keeps a linked row its own price instead of folding it into the canonical asset', async () => {
  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    const { splitRows } = JSON.parse(String(init?.body))
    const nodes = splitRows
      ? [{ id: 'gold', assetId: 'gold', price: 100 }, { id: 'gold-peg', assetId: 'gold-peg', price: 97 }]
      : [{ id: 'gold', assetId: 'gold', price: 100, members: [{ assetId: 'gold' }, { assetId: 'gold-peg' }] }]
    return new Response(JSON.stringify({ quoteAssetId: 'usd', nodes }), { status: 200 })
  })
  const { prices } = await fetchPortfolioPriceMap(['p1'])
  expect(prices['gold-peg']?.price).toBe(97)
})

it('keeps the prices of each portfolio apart, and of what lies in none', async () => {
  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    expect(JSON.parse(String(init?.body))).toMatchObject({ scope: 'HEATMAP_SCOPE_BALANCE', groupBy: 'HEATMAP_GROUP_BY_PORTFOLIO', splitRows: true })
    const nodes = [
      { id: 'p1', label: 'one' }, { id: 'unassigned' },
      { id: 'p1:gold', parentId: 'p1', assetId: 'gold', price: 100, colorValue: 2 },
      { id: 'unassigned:peg', parentId: 'unassigned', assetId: 'peg', price: 97 },
    ]
    return new Response(JSON.stringify({ nodes }), { status: 200 })
  })
  expect(await fetchMyPriceMap()).toEqual({ p1: { gold: { price: 100, change24h: 2 } }, unassigned: { peg: { price: 97 } } })
})

// A backend up to 0.38.0 leaves an exact zero out as well, so there a node
// without a change may be either, and saying +0.0% would be a guess.
it('takes a zero for a change only when the backend says it', async () => {
  const nodes = [{ id: 'flat', assetId: 'flat', price: 1, colorValue: 0 }, { id: 'new', assetId: 'new', price: 1 }]
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ nodes }), { status: 200 }))
  const { prices } = await fetchPortfolioPriceMap(['p1'])
  expect(prices.flat.change24h).toBe(0)
  expect(prices.new).toEqual({ price: 1, change24h: undefined })
})

it('fails when the map does, so that nothing passes for unpriced', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 500 }))
  await expect(fetchMyPriceMap()).rejects.toThrow()
})
