import { describe, expect, it } from 'vitest'
import type {
  GetYieldRatesResponse,
  OutflowMeasure,
  YieldAlertCheck,
  YieldAlertEnd,
  YieldKind,
  YieldRate,
  YieldSource,
} from '@/lib/api/backend-types'
import {
  alertSummary,
  alertText,
  bondDates,
  emptyKindReason,
  endReason,
  mergeYields,
  partNote,
  percent,
  poolCheckLines,
  premiumText,
} from './view'

const NO_DATA = { rates: [], sources: [] }

describe('premiumText', () => {
  const bond = (rest: Partial<YieldRate>): YieldRate => ({
    id: 'b',
    kind: 'YIELD_KIND_CORPORATE_BOND',
    currency: 'RUB',
    rate: '18',
    ...rest,
  })

  it.each([
    ['no rate', bond({ rate: undefined }), 'the source states no rate'],
    ['a coin', { id: 'p', kind: 'YIELD_KIND_LIQUID_STAKING', rate: '3' } as YieldRate, 'paid in a coin, which has no risk-free rate'],
    ['no currency', { id: 'p', kind: 'YIELD_KIND_STABLECOIN', rate: '3' } as YieldRate, 'the source does not state the currency'],
    ['a currency with no base', { id: 'p', kind: 'YIELD_KIND_STABLECOIN', currency: 'EUR', rate: '3' } as YieldRate, 'no risk-free rate for EUR'],
    ['an amortising bond', bond({ bond: { amortizing: true, termDays: 90 } }), 'repaid in parts, so no single term to compare'],
    ['unconfirmed terms', bond({ bond: { termsUnconfirmed: true } }), "the exchange has not confirmed the bond's terms"],
    ['an unknown term', bond({ bond: { maturityDate: '2030-01-01' } }), 'the day the yield runs to is not confirmed'],
    ['nothing that explains it', bond({ bond: { termDays: 90 } }), 'not given, and the answer does not say why'],
  ])('says why there is none: %s', (_, rate, reason) => {
    expect(premiumText(rate, NO_DATA)).toEqual({ detail: reason })
  })

  it('names the unread source of the risk-free rate', () => {
    const rate: YieldRate = { id: 'p', kind: 'YIELD_KIND_STABLECOIN', currency: 'USD', rate: '3' }
    const sources = [{ source: 'fred', unavailableReason: 'no key' }]
    expect(premiumText(rate, { rates: [], sources }).detail).toBe('risk-free rate not read. FRED: no key')
  })

  it('keeps a premium of zero and one below zero as numbers', () => {
    const premium = (points: string) => premiumText(bond({ premium: { points, basis: 'RISK_FREE_BASIS_CBR_KEY_RATE', riskFreeRate: '20' } }), NO_DATA)
    expect(premium('0')).toEqual({ points: '0.00 pts', detail: 'over Bank of Russia key rate (20.00%)' })
    expect(premium('-0.4').points).toBe('-0.40 pts')
  })
})

it('does not print a small rate as zero', () => {
  expect(percent('0.001')).toBe('0.001%')
  expect(percent('0')).toBe('0.00%')
})

describe('bondDates', () => {
  const r: YieldRate = {
    id: 'b',
    kind: 'YIELD_KIND_CORPORATE_BOND',
    bond: { termDays: 400, yieldToDate: '2028-01-20', maturityDate: '2028-01-20' },
  }

  it('confirms a corporate date only by a current answer of the exchange', () => {
    const unconfirmed = ['yield to 2028-01-20 (not confirmed by the exchange)']
    expect(bondDates(r, [{ source: 'moex', available: true }])).toEqual(['yield to 2028-01-20'])
    expect(bondDates(r, [{ source: 'moex', available: true, refreshFailed: true }])).toEqual(unconfirmed)
    expect(bondDates(r, [{ source: 'moex' }])).toEqual(unconfirmed)
    expect(bondDates(r, [])).toEqual(unconfirmed)
  })
})

describe('mergeYields', () => {
  it('keeps a source available when one part read it, and marks a failed refresh from any', () => {
    const { sources } = mergeYields([
      { kinds: ['YIELD_KIND_STABLECOIN'], data: { sources: [{ source: 'fred', unavailableReason: 'down' }] } },
      { kinds: ['YIELD_KIND_US_TREASURY'], data: { sources: [{ source: 'fred', available: true, refreshFailed: true }] } },
      { kinds: ['YIELD_KIND_OFZ'], data: { sources: [{ source: 'fred', available: true }] } },
    ])
    expect(sources).toEqual([{ source: 'fred', available: true, refreshFailed: true }])
  })

  it('keeps the kinds any part has not read in full', () => {
    const fred = (unreadKinds?: YieldKind[], available = true) => ({ sources: [{ source: 'fred', available, unreadKinds }] })
    const merged = (...answers: GetYieldRatesResponse[]) =>
      mergeYields(answers.map((data) => ({ kinds: ['YIELD_KIND_US_TREASURY'], data }))).sources[0]
    const unread: YieldKind[] = ['YIELD_KIND_US_TREASURY']
    expect(merged(fred(unread), fred())).toMatchObject({ available: true, unreadKinds: unread })
    expect(merged(fred(), fred(unread))).toMatchObject({ available: true, unreadKinds: unread })
    expect(merged(fred(), fred(unread, false))).toMatchObject({ available: true, unreadKinds: unread })
    expect(merged(fred(unread), fred(unread)).unreadKinds).toEqual(unread)
    expect(merged(fred(), fred()).unreadKinds).toBeUndefined()
  })

  // Backend v0.36.0 knows pools only. It drops a kind it does not know from the
  // request, and a request with no kinds asks for everything.
  it('lists pools once when an older backend answers every request with them, and says what it lacks', () => {
    const pools = {
      rates: [{ id: 'p', kind: 'YIELD_KIND_STABLECOIN' } as YieldRate],
      groups: [{ kind: 'YIELD_KIND_STABLECOIN' } as const],
      sources: [{ source: 'defillama', available: true }],
    }
    const data = mergeYields([
      { kinds: ['YIELD_KIND_STABLECOIN', 'YIELD_KIND_LIQUID_STAKING'], data: pools },
      { kinds: ['YIELD_KIND_US_TREASURY'], data: pools },
      { kinds: ['YIELD_KIND_MONEY_MARKET', 'YIELD_KIND_OFZ'], data: pools },
    ])
    expect(data.rates).toHaveLength(1)
    expect(data.groups).toHaveLength(1)
    expect(emptyKindReason('YIELD_KIND_LIQUID_STAKING', data)).toBe('None listed')
    for (const kind of ['YIELD_KIND_US_TREASURY', 'YIELD_KIND_MONEY_MARKET', 'YIELD_KIND_OFZ'] as const) {
      expect(emptyKindReason(kind, data)).toBe('Unavailable: not supported by this backend version')
    }
  })

  it('leaves the other kinds alone when one request fails or is slow', () => {
    const data = mergeYields([
      { kinds: ['YIELD_KIND_STABLECOIN'], data: { rates: [{ id: 'p' }] } },
      { kinds: ['YIELD_KIND_US_TREASURY'], error: 'HTTP 503' },
      { kinds: ['YIELD_KIND_OFZ'], pending: true },
    ])
    expect(data.rates).toHaveLength(1)
    expect(emptyKindReason('YIELD_KIND_US_TREASURY', data)).toBe('Unavailable: HTTP 503')
    expect(emptyKindReason('YIELD_KIND_OFZ', data)).toBe('Loading…')
  })
})

describe('alerts', () => {
  const check = (poolId: string, kind: 'RATE_JUMP' | 'OUTFLOW', state: string, reason?: string) =>
    ({ poolId, kind: `YIELD_ALERT_KIND_${kind}`, state: `YIELD_ALERT_STATE_${state}`, reason }) as YieldAlertCheck
  const calm = (id: string) => [check(id, 'RATE_JUMP', 'ORDINARY'), check(id, 'OUTFLOW', 'ORDINARY')]
  const checkedOn = '2026-06-17'

  it('calls it calm only when both checks were measured', () => {
    expect(poolCheckLines('a', { checkedOn, checks: calm('a') })).toEqual(['no events on 2026-06-17'])
    const half = [check('a', 'RATE_JUMP', 'NOT_ENOUGH_DATA', 'fewer than 25 days'), check('a', 'OUTFLOW', 'ORDINARY')]
    expect(poolCheckLines('a', { checkedOn, checks: half })).toEqual(['Rate: not enough data yet (fewer than 25 days)'])
  })

  it('reads an unknown state, a missing pool and an empty record as not known, never as calm', () => {
    const odd = [check('a', 'RATE_JUMP', 'SOMETHING_NEW'), check('a', 'OUTFLOW', 'ORDINARY')]
    expect(poolCheckLines('a', { checkedOn, checks: odd })).toEqual(['Rate: not known'])
    expect(poolCheckLines('b', { checkedOn, checks: odd })).toEqual(['not checked'])
    expect(poolCheckLines('a', {})).toEqual(['not enough data yet'])
  })

  it('tells no history, partial history and calm apart in the summary', () => {
    expect(alertSummary({ stale: true })).toMatch(/^Not enough data yet: no day is on record/)
    const none = [check('a', 'RATE_JUMP', 'NOT_ENOUGH_DATA'), check('a', 'OUTFLOW', 'NOT_ENOUGH_DATA')]
    expect(alertSummary({ checkedOn, checks: none })).toMatch(/^Not enough data yet to check every pool in full/)
    expect(alertSummary({ checkedOn, checks: [...none, ...calm('b')] })).toMatch(/^Not enough data yet for 1 of 2 pools/)
    expect(alertSummary({ checkedOn, checks: calm('b') })).toBe('No events in 1 pool. Checked on 2026-06-17.')
  })

  it('does not call it calm when one of the two checks is missing', () => {
    const checks = [check('a', 'RATE_JUMP', 'ORDINARY'), ...calm('b')]
    expect(poolCheckLines('a', { checkedOn, checks })).toEqual(['Size: not known'])
    expect(alertSummary({ checkedOn, checks })).toMatch(/^Not enough data yet for 1 of 2 pools/)
  })

  it('does not call it calm when a limit is passed and no event is listed', () => {
    const checks = [check('a', 'RATE_JUMP', 'OVER_LIMIT'), check('a', 'OUTFLOW', 'ORDINARY')]
    expect(alertSummary({ checkedOn, checks })).toBe('Some pools are over a limit. Checked on 2026-06-17.')
  })

  it('says when an old check is all there is', () => {
    expect(alertSummary({ checkedOn, checks: calm('a'), stale: true })).toContain('the source has not answered since')
  })

  it('says a lending market shrank without saying who left', () => {
    const outflow = { change1dPercent: '-12', inCoins: false }
    const { title, detail } = alertText({ id: 'x', kind: 'YIELD_ALERT_KIND_OUTFLOW', startedOn: '2026-06-16', measure: { outflow } })
    expect(title).toBe('Available size fell since 2026-06-16')
    expect(detail).toBe('-12.00% in a day, in 7 days not measured. In a lending market this can be new loans as well as withdrawals.')
  })

  const outflow = (measured?: OutflowMeasure, inCoins?: boolean) =>
    alertText({
      id: 'x',
      kind: 'YIELD_ALERT_KIND_OUTFLOW',
      startedOn: '2026-06-16',
      measure: { outflow: { change1dPercent: '-12', change7dPercent: '-21', inCoins, measured } },
    })
  const FIGURES = '-12.00% in a day, -21.00% in 7 days'
  const LOANS = ' In a lending market this can be new loans as well as withdrawals.'

  it.each([
    ['deposits', outflow('OUTFLOW_MEASURE_DEPOSITS'), 'Deposits fell', `${FIGURES}, counted in deposits.`],
    ['coins', outflow('OUTFLOW_MEASURE_COINS', true), 'Staked coins fell', `${FIGURES}, counted in staked coins.`],
    ['size', outflow('OUTFLOW_MEASURE_SIZE'), 'Available size fell', `${FIGURES}.${LOANS}`],
    ['a backend that names no measure', outflow(), 'Available size fell', `${FIGURES}.${LOANS}`],
    ['the same, in coins', outflow(undefined, true), 'Available size fell', `${FIGURES}, counted in staked coins.`],
  ])('says what fell: %s', (_name, { title, detail }, fell, figures) => {
    expect(title).toBe(`${fell} since 2026-06-16`)
    expect(detail).toBe(figures)
  })

  it('names the check by what it measures', () => {
    const measured = (m: OutflowMeasure) => [
      check('a', 'RATE_JUMP', 'ORDINARY'),
      { ...check('a', 'OUTFLOW', 'OVER_LIMIT'), measure: { outflow: { measured: m } } },
    ]
    const lines = (m: OutflowMeasure) => poolCheckLines('a', { checkedOn, checks: measured(m) })
    expect(lines('OUTFLOW_MEASURE_DEPOSITS')).toEqual(['Deposits: over the limit'])
    expect(lines('OUTFLOW_MEASURE_COINS')).toEqual(['Staked coins: over the limit'])
    expect(lines('OUTFLOW_MEASURE_SIZE')).toEqual(['Size: over the limit'])
  })

  it.each<[YieldAlertEnd | undefined, RegExp]>([
    ['YIELD_ALERT_END_ORDINARY', /back within the limits/],
    ['YIELD_ALERT_END_POOL_GONE', /off the record for more than seven days/],
    ['YIELD_ALERT_END_RULE_OFF', /turned off in the settings/],
    ['YIELD_ALERT_END_MEASURE_CHANGED', /measured by something else.*neither confirmed nor refuted/],
    [undefined, /the reason is not given/],
    ['SOMETHING_NEW' as YieldAlertEnd, /the reason is not given/],
  ])('says why an event ended: %s', (endedBecause, words) => {
    expect(endReason({ id: 'x', endedOn: '2026-06-12', endedBecause })).toMatch(words)
  })

  it('gives both days of an event that is over, and does not call its last measure old', () => {
    const { title, detail } = alertText(
      { id: 'x', kind: 'YIELD_ALERT_KIND_RATE_JUMP', startedOn: '2026-06-10', endedOn: '2026-06-12', lastCheckedOn: '2026-06-12' },
      checkedOn
    )
    expect(title).toBe('Rate change from 2026-06-10 to 2026-06-12')
    expect(detail).not.toContain('Last measured')
  })

  it('names the direction of a rate event', () => {
    const event = (points?: string) =>
      alertText({ id: 'x', kind: 'YIELD_ALERT_KIND_RATE_JUMP', startedOn: '2026-06-14', measure: { rate: { points } } }).title
    expect(event('1.9')).toBe('Rate jump since 2026-06-14')
    expect(event('-1.9')).toBe('Rate drop since 2026-06-14')
    expect(event()).toBe('Rate change since 2026-06-14')
  })

  it('names the day of an event the last check did not reach', () => {
    const alert = { id: 'x', kind: 'YIELD_ALERT_KIND_RATE_JUMP', startedOn: '2026-06-10', lastCheckedOn: '2026-06-12' } as const
    expect(alertText(alert, checkedOn).detail).toContain('Last measured on 2026-06-12.')
    expect(alertText(alert, '2026-06-12').detail).not.toContain('Last measured')
  })
})

describe('a source not read in full', () => {
  it('is not said to be read once nobody asks for it any more', () => {
    const cbr = { source: 'cbr', available: true, unreadKinds: ['YIELD_KIND_MONEY_MARKET'] as YieldKind[], givenUp: true }
    expect(partNote(cbr)).toBe('Bank of Russia did not answer in full in time. Not complete: Russian money market.')
    expect(partNote({ ...cbr, available: false })).toBe('Bank of Russia did not answer in time: nothing of it is shown.')
    expect(emptyKindReason('YIELD_KIND_MONEY_MARKET', withSources(cbr))).toBe('Did not answer in time: Bank of Russia')
    const ruonia: YieldRate = { id: 'r', kind: 'YIELD_KIND_MONEY_MARKET', currency: 'RUB', rate: '19' }
    expect(premiumText(ruonia, { rates: [], sources: [cbr] }).detail).toBe('not given. Bank of Russia: did not answer in time')
  })

  it('is awaited while any part still asks for it', () => {
    const answer = { sources: [{ source: 'fred', unreadKinds: ['YIELD_KIND_US_TREASURY'] as YieldKind[] }] }
    const merged = (...givenUp: boolean[]) =>
      mergeYields(givenUp.map((g) => ({ kinds: ['YIELD_KIND_US_TREASURY'], data: answer, givenUp: g }))).sources[0].givenUp
    expect(merged(true, true)).toBe(true)
    expect(merged(true, false)).toBeUndefined()
    expect(merged(false, true)).toBeUndefined()
  })

  it('is named beside a premium that is not given', () => {
    const rate: YieldRate = { id: 'p', kind: 'YIELD_KIND_STABLECOIN', currency: 'USD', rate: '5' }
    const fred: YieldSource = { source: 'fred', available: true, unreadKinds: ['YIELD_KIND_US_TREASURY'] }
    expect(premiumText(rate, { rates: [], sources: [fred] }).detail).toBe('not given. FRED: still being read')
  })

  const staking: YieldKind[] = ['YIELD_KIND_LIQUID_STAKING']
  const withSources = (...sources: YieldSource[]) => ({ ...mergeYields([]), sources, minSizeUsd: '50000000' })

  it('is told from one that failed, and speaks of recorded pools only for the pools', () => {
    expect(partNote({ source: 'defillama', available: true, unreadKinds: staking })).toBe(
      'DefiLlama was not read in full. Liquid staking: only pools recorded here in the last seven days are listed.'
    )
    expect(partNote({ source: 'moex', available: true, unreadKinds: ['YIELD_KIND_OFZ', 'YIELD_KIND_CORPORATE_BOND'] })).toBe(
      'Moscow Exchange is still being read. Not complete yet: OFZ, Russian corporate bonds.'
    )
    expect(partNote({ source: 'fred', unreadKinds: ['YIELD_KIND_US_TREASURY'] })).toBe(
      'FRED is still being read: nothing of it is shown yet.'
    )
    expect(partNote({ source: 'fred', unavailableReason: 'down' })).toBeUndefined()
    expect(partNote({ source: 'fred', available: true, unreadKinds: [] })).toBeUndefined()
  })

  it('is the reason a kind has no rates, and not that none are listed', () => {
    const cbr: YieldSource = { source: 'cbr', available: true, unreadKinds: ['YIELD_KIND_MONEY_MARKET'] }
    expect(emptyKindReason('YIELD_KIND_MONEY_MARKET', withSources(cbr))).toBe('Still being read: Bank of Russia')
    expect(emptyKindReason('YIELD_KIND_MONEY_MARKET', withSources({ ...cbr, available: false, unavailableReason: 'not read yet' }))).toBe(
      'Still being read: Bank of Russia'
    )
    const pools: YieldSource = { source: 'defillama', available: true, unreadKinds: staking }
    expect(emptyKindReason('YIELD_KIND_LIQUID_STAKING', withSources(pools))).toMatch(/^DefiLlama was not read in full/)
    expect(emptyKindReason('YIELD_KIND_STABLECOIN', withSources(pools))).toBe('No pools of $50M or more are listed')
  })
})
