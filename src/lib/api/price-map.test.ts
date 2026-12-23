import { expect, it, vi } from 'vitest'
import { fetchPortfolioPriceMap } from './price-map'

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
