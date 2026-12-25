import { describe, expect, it } from 'vitest'
import type { Asset, Holding, IdentityVerdict, Portfolio, ValuationCoverage } from '@/lib/api/backend-types'
import {
  holdingPortfolio,
  holdingStatus,
  pricingEvidence,
  statusExplanation,
  statusLabel,
} from './valuation-status'

const holding: Holding = {
  id: 'h-1',
  amount: '100',
  decimals: 2,
  assetId: 'a-1',
  accountId: 'acc-1',
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
}

// A contested ticker is never asked about, so its pricing record can carry no
// attempt at all. Read as an ordinary record it would say "every source was
// asked and none answered" — a claim about the market nobody observed.
describe('contested ticker', () => {
  it('names the contest when the coverage sample carries the position', () => {
    const coverage: ValuationCoverage = {
      unpriced: [{ holdingId: 'h-1', assetId: 'a-1', reason: 'UNPRICED_REASON_AMBIGUOUS_TICKER' }],
    }
    const status = holdingStatus(holding, undefined, coverage, false)
    expect(status).toEqual({ kind: 'unpriced', reason: 'AMBIGUOUS_TICKER', askedSince: undefined, sourcesAsked: undefined })
    expect(statusExplanation(status)).toContain('may be the real asset')
  })

  it('reads the contest, not silence, from a record with no attempts', () => {
    const coverage: ValuationCoverage = { unpriced: [], unpricedTruncated: true, unpricedCount: 80 }
    const status = holdingStatus(holding, undefined, coverage, false, {
      state: 'known',
      status: { assetId: 'a-1', ambiguousTicker: true },
    })
    expect(status).toEqual({ kind: 'unpriced', reason: 'AMBIGUOUS_TICKER' })
    expect(statusExplanation(status)).not.toContain('none has ever answered')
  })

  it('tells the asset page the same thing', () => {
    const text = pricingEvidence({ state: 'known', status: { assetId: 'a-1', ambiguousTicker: true } })
    expect(text).toContain('claims this ticker')
    expect(text).not.toContain('none has ever answered')
  })
})

// An unpriced reason is a fact about the asset's quote, so the capped coverage
// sample must not split two positions of one asset into two answers: the one
// outside the sample would otherwise say the reason was not disclosed, right
// below its twin stating it.
describe('per-asset reason fallback', () => {
  it('gives a position outside the sample the reason recorded for its twin', () => {
    const twin: Holding = { ...holding, id: 'h-2', accountId: 'acc-2' }
    const coverage: ValuationCoverage = {
      unpriced: [{ holdingId: 'h-1', assetId: 'a-1', reason: 'UNPRICED_REASON_THIN_MARKET' }],
      unpricedTruncated: true,
      unpricedCount: 80,
    }
    // A stored price exists: without the fallback this record alone would read
    // the outside position as priced-unusable.
    const pricing = {
      state: 'known',
      status: { assetId: 'a-1', everPriced: true, lastAskedAt: '2026-10-02T00:00:00Z' },
    } as const

    for (const h of [holding, twin]) {
      const status = holdingStatus(h, undefined, coverage, false, pricing)
      expect(status).toMatchObject({ kind: 'unpriced', reason: 'THIN_MARKET' })
      const text = statusExplanation(status)
      expect(text).toContain('too thin to sell this position')
      expect(text).not.toContain('did not disclose it')
    }
  })
})

// A market is weighed against all its owner has, so two owners may get two answers.
describe('the same asset held by two people', () => {
  const portfolio = (id: string, access?: Portfolio['access']): Portfolio => ({
    id, userId: 'u', name: id, access, marks: { inTotal: true }, createdAt: '', updatedAt: '',
  })
  const own = portfolio('own')
  const theirs = portfolio('theirs', 'PORTFOLIO_ACCESS_LEVEL_VIEW')
  const other = portfolio('other', 'PORTFOLIO_ACCESS_LEVEL_VIEW')
  const thin = (sharedPortfolioId?: string) => ({
    unpriced: [{ holdingId: 'h-9', assetId: 'a-1', reason: 'UNPRICED_REASON_THIN_MARKET', sharedPortfolioId }],
  })
  const kind = (coverage: ReturnType<typeof thin>, isPriced: boolean, p?: Portfolio) =>
    holdingStatus(holding, undefined, coverage, isPriced, undefined, p).kind

  it.each([['in a portfolio', own], ['in none', undefined]])('does not take their reason for mine, %s', (_name, p) => {
    expect(kind(thin('theirs'), true, p)).toBe('counted')
    expect(kind(thin('theirs'), false, p)).toBe('unknown')
    expect(kind(thin(), false, p)).toBe('unpriced')
  })

  it('does not take mine or a third one\'s for theirs', () => {
    expect(kind(thin(), false, theirs)).toBe('unknown')
    expect(kind(thin(), false, other)).toBe('unknown')
    expect(kind(thin('theirs'), false, other)).toBe('unknown')
    expect(kind(thin('theirs'), false, theirs)).toBe('unpriced')
  })

  it('takes the price of the position itself over a reason for another one', () => {
    expect(kind(thin(), true, own)).toBe('counted')
  })
})

// The asset page lists every holding raw, but reads price and coverage from the
// cross-portfolio summary, which skips portfolios flagged out of totals. A
// position in one must say so, instead of borrowing the verdict the summary
// reached about the asset's OTHER positions, or the silence it has about none.
describe('portfolio kept out of totals', () => {
  const stamp = { userId: 'u-1', createdAt: holding.createdAt, updatedAt: holding.updatedAt }
  const real: Portfolio = { ...stamp, id: 'p-real', name: 'Main' }
  const paper: Portfolio = { ...stamp, id: 'p-paper', name: 'Paper model', excludedFromTotals: true }
  const portfolioById = new Map([real, paper].map((p) => [p.id, p]))
  const accountById = new Map([
    ['acc-real', { portfolioId: 'p-real' }],
    ['acc-paper', { portfolioId: 'p-paper' }],
  ])
  const inPaper: Holding = { ...holding, id: 'h-paper', accountId: 'acc-real', portfolioId: 'p-paper' }

  it('is out of totals even though the asset is priced in a real portfolio', () => {
    // The summary saw the asset priced through the real-portfolio position.
    const status = holdingStatus(
      inPaper,
      undefined,
      { unpriced: [] },
      true,
      undefined,
      holdingPortfolio(inPaper, accountById, portfolioById)
    )
    expect(status).toEqual({
      kind: 'portfolio-not-in-totals',
      portfolioId: 'p-paper',
      portfolioName: 'Paper model',
    })
    expect(statusLabel(status)).toContain('Paper model')
    expect(statusExplanation(status)).toContain('Paper model')

    // Its twin in the real portfolio is still counted.
    const twin: Holding = { ...holding, id: 'h-real', accountId: 'acc-real' }
    expect(
      holdingStatus(twin, undefined, { unpriced: [] }, true, undefined, holdingPortfolio(twin, accountById, portfolioById))
    ).toEqual({ kind: 'counted' })
  })

  it('is out of totals, not unpriced, when held only in the flagged portfolio', () => {
    // Inherited from the account: the holding carries no portfolio of its own.
    const viaAccount: Holding = { ...holding, accountId: 'acc-paper' }
    // The summary never saw the asset: not priced, the sample is truncated.
    const coverage: ValuationCoverage = { unpriced: [], unpricedTruncated: true, unpricedCount: 80 }
    const status = holdingStatus(
      viaAccount,
      undefined,
      coverage,
      false,
      { state: 'never-asked' },
      holdingPortfolio(viaAccount, accountById, portfolioById)
    )
    expect(status).toMatchObject({ kind: 'portfolio-not-in-totals', portfolioName: 'Paper model' })
  })

  it('leaves a holding excluded by hand as excluded by hand', () => {
    const both: Holding = { ...inPaper, excluded: true }
    expect(holdingStatus(both, undefined, undefined, false, undefined, paper)).toEqual({
      kind: 'excluded-manual',
    })
  })
})

// The backend quarantines scam and impersonation only. A suspect asset waits for
// a review and counts meanwhile, so an excluded holding of one was not excluded
// by its verdict.
describe('verdict of an excluded holding', () => {
  const status = (identityVerdict: IdentityVerdict) =>
    holdingStatus({ ...holding, excluded: true }, { id: 'a-1', identityVerdict } as Asset, undefined, false)

  it.each(['scam', 'impersonation'] as const)('names %s as the reason', (verdict) => {
    expect(status(verdict)).toEqual({ kind: 'excluded-verdict', verdict })
  })

  it('does not blame suspect', () => {
    expect(status('suspect')).toEqual({ kind: 'excluded-manual' })
  })
})
