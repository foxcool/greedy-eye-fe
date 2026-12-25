import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listRules } from './automation-api'

beforeEach(() => {
  vi.mocked(fetch).mockReset()
})

describe('listRules', () => {
  it('follows nextPageToken until absent', async () => {
    let call = 0
    vi.mocked(fetch).mockImplementation(async () => {
      call++
      return new Response(
        JSON.stringify({
          rules: [{ id: `r-${call}` }],
          nextPageToken: call < 2 ? 'next' : '',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    const rules = await listRules({ portfolioId: 'p1' })
    expect(rules.map((r) => r.id)).toEqual(['r-1', 'r-2'])
  })

  it('throws past the page limit instead of returning a truncated list', async () => {
    vi.mocked(fetch).mockImplementation(async () =>
      new Response(JSON.stringify({ rules: [{ id: 'r' }], nextPageToken: 'loop' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    await expect(listRules()).rejects.toThrow(
      'more than 25000 rules: the list would be incomplete'
    )
  })
})
