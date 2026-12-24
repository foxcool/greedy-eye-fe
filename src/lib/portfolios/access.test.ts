import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api/client'
import type { Portfolio } from '@/lib/api/backend-types'
import { inRunway, inTotal, isMissingCall, isNotFound, mayEditTargets, portfolioRefusal } from './access'

const own: Portfolio = { id: 'p', userId: 'u', name: 'Demo', createdAt: '', updatedAt: '' }
const guest: Portfolio = { ...own, access: 'PORTFOLIO_ACCESS_LEVEL_VIEW' }

describe('where a portfolio counts', () => {
  it('goes by the marks of the server, over the owner\'s flag', () => {
    const marked = { ...own, excludedFromTotals: true, marks: { inTotal: true } }
    expect([inTotal(marked), inRunway(marked)]).toEqual([true, false])
    expect([inTotal({ ...own, marks: {} }), inRunway({ ...own, marks: {} })]).toEqual([false, false])
  })

  it('goes by the flag on a backend without marks, and never counts somebody else\'s', () => {
    expect([inTotal(own), inRunway(own)]).toEqual([true, true])
    expect(inTotal({ ...own, excludedFromTotals: true })).toBe(false)
    expect(inTotal(guest)).toBe(false)
  })
})

it('lets an editor change target shares, and a viewer not', () => {
  expect(mayEditTargets(own)).toBe(true)
  expect(mayEditTargets(guest)).toBe(false)
  expect(mayEditTargets({ ...guest, access: 'PORTFOLIO_ACCESS_LEVEL_EDIT' })).toBe(true)
})

it('tells a call the backend does not have from a thing that is not there', () => {
  const noRoute = new ApiError(404, 'HTTP 404', {})
  const notThere = new ApiError(404, 'portfolio not found', { code: 'not_found' })
  expect([isMissingCall(noRoute), isNotFound(noRoute)]).toEqual([true, false])
  expect([isMissingCall(notThere), isNotFound(notThere)]).toEqual([false, true])
  expect(portfolioRefusal(notThere)).toContain('may have withdrawn your access')
  expect(portfolioRefusal(new Error('HTTP 503'))).toBe('HTTP 503')
})
