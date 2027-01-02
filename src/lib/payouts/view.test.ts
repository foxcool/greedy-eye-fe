import { describe, expect, it } from 'vitest'
import type { PayoutPaper } from '@/lib/api/backend-types'
import { paperGaps, paperLabel } from './view'

// Invented papers; the codes only have the form of an ISIN.
const paper = (symbol: string | undefined, name: string | undefined): PayoutPaper => ({ assetId: 'a', symbol, name })

describe('paperLabel', () => {
  it.each([
    ['a ticker stays', 'DEMO', 'Demo Shipping', 'DEMO'],
    ['a code like an ISIN gives way to the name', 'RU000A0DEMO1', 'Demo Issuer 01', 'Demo Issuer 01'],
    ['so does one of another country', 'US0000DEMO12', 'Sample Software', 'Sample Software'],
    ['a code like an ISIN stays when there is no name', 'RU000A0DEMO1', undefined, 'RU000A0DEMO1'],
    ['a name that is the ISIN itself is said once', 'RU000A0DEMO1', 'RU000A0DEMO1', 'RU000A0DEMO1'],
    ['a name of spaces is no name', 'RU000A0DEMO1', '  ', 'RU000A0DEMO1'],
    ['nor is it one without a symbol', '', '  ', 'unnamed paper'],
    ['spaces around a name are cut', 'RU000A0DEMO1', ' Demo Issuer 01 ', 'Demo Issuer 01'],
    ['a long ticker is not an ISIN', 'DEMOLONGTICK', 'Demo Long', 'DEMOLONGTICK'],
    ['a longer code is not an ISIN', 'RU000A0DEMO12', 'Demo Long', 'RU000A0DEMO12'],
    ['a name stands in for no symbol', undefined, 'Demo Shipping', 'Demo Shipping'],
    ['nothing is known', undefined, undefined, 'unnamed paper'],
  ])('%s', (_, symbol, name, label) => {
    expect(paperLabel(paper(symbol, name))).toBe(label)
  })

  it('says that a paper the answer does not describe is unnamed', () => {
    expect(paperLabel(undefined)).toBe('unnamed paper')
  })
})

it('names papers without a schedule by name, with the ISIN beside it', () => {
  const gaps = paperGaps({
    source: 'tinvest',
    papers: [
      { ...paper('RU000A0DEMO1', 'Demo Issuer 01'), gap: 'PAYOUT_GAP_NOT_BOUND' },
      { ...paper('DEMO', 'Demo Shipping'), gap: 'PAYOUT_GAP_NOT_BOUND' },
      { ...paper('RU000A0DEMO3', 'RU000A0DEMO3'), gap: 'PAYOUT_GAP_NOT_BOUND' },
      { ...paper('RU000A0DEMO2', 'Demo Issuer 02'), readAt: '2026-06-01T05:00:00Z', stale: true, gap: 'PAYOUT_GAP_UNREADABLE' },
    ],
  })
  expect(gaps?.lines).toEqual([
    'No schedule, not tied to a paper of T-Invest: Demo Issuer 01 (RU000A0DEMO1), DEMO, RU000A0DEMO3',
    'More than 7 days old, T-Invest failed to answer: Demo Issuer 02 (RU000A0DEMO2, read 2026-06-01)',
  ])
})
