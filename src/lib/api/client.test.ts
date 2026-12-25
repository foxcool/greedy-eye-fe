import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient, ApiError } from './client'

const refreshSession = vi.fn()
vi.mock('@/lib/auth/api', () => ({ currentSession: () => 0, refreshSession: () => refreshSession(), shownUserHeader: () => ({}) }))
const RENEWED = { authenticated: true, userId: 'ann', email: 'ann@demo.test', roles: [] }

function respond(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  refreshSession.mockReset()
})

// The client never retries (see query-client.ts); its one re-send follows a
// 401 refresh.
describe('ApiClient sending', () => {
  it('sends a failing call once', async () => {
    vi.mocked(fetch).mockResolvedValue(respond(503))
    await expect(apiClient.post('/rpc', {})).rejects.toBeInstanceOf(ApiError)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('refreshes on 401 and re-sends once', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(respond(401)).mockResolvedValueOnce(respond(200, { ok: true }))
    refreshSession.mockResolvedValue(RENEWED)

    await expect(apiClient.post('/rpc', {})).resolves.toEqual({ ok: true })
    expect(refreshSession).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not refresh twice when the re-sent call is still 401', async () => {
    vi.mocked(fetch).mockResolvedValue(respond(401))
    refreshSession.mockResolvedValue(RENEWED)

    await expect(apiClient.post('/rpc', {})).rejects.toMatchObject({ status: 401 })
    expect(refreshSession).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
