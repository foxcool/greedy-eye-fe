import type {
  GetYieldAlertsResponse,
  GetYieldRatesResponse,
  YieldAlertCheck,
  YieldKind,
  YieldRate,
} from '@/lib/api/backend-types'

// Yields for demo mode, in the shapes GetYieldRates and GetYieldAlerts return.
// Every number, protocol and issuer is invented. The set covers what the page
// has to say: marks, an offer, unconfirmed terms, a source that did not answer,
// open events and pools with too little history.

const READ_AT = '2026-06-17T09:30:00Z'
const DAY = '2026-06-16'
const DEFAULT_MIN_SIZE = '50000000'

const TREASURY_3M = '4.2'

function pool(
  id: string,
  name: string,
  chain: string,
  protocol: string,
  sizeUsd: string,
  [baseRate, rewardRate]: [string, string?],
  rest: Partial<YieldRate> & { assetId?: string; marks?: { mostlyRewards?: boolean; unusuallyHigh?: boolean } } = {}
): YieldRate {
  const { marks, assetId, ...fields } = rest
  const rate = (Number(baseRate) + Number(rewardRate ?? 0)).toFixed(2)
  return {
    id,
    kind: 'YIELD_KIND_STABLECOIN',
    source: 'defillama',
    name,
    currency: 'USD',
    rate,
    readAt: READ_AT,
    premium: {
      basis: 'RISK_FREE_BASIS_US_TREASURY_3M',
      riskFreeRate: TREASURY_3M,
      points: (Number(rate) - Number(TREASURY_3M)).toFixed(2),
    },
    pool: { chain, protocol, sizeUsd, baseRate, rewardRate, assetId, ...marks },
    ...fields,
  }
}

const COIN = { kind: 'YIELD_KIND_LIQUID_STAKING', currency: undefined, premium: undefined } as const

function treasury(id: string, name: string, termDays: number, rate: string): YieldRate {
  return {
    id,
    kind: 'YIELD_KIND_US_TREASURY',
    source: 'fred',
    name,
    currency: 'USD',
    rate,
    readAt: READ_AT,
    observationDate: DAY,
    premium: {
      basis: 'RISK_FREE_BASIS_US_TREASURY_3M',
      riskFreeRate: TREASURY_3M,
      points: (Number(rate) - Number(TREASURY_3M)).toFixed(2),
    },
    bond: { termDays },
  }
}

function rouble(kind: YieldKind, id: string, name: string, rate: string, rest: Partial<YieldRate>): YieldRate {
  return { id, kind, source: 'tinvest', name, currency: 'RUB', rate, readAt: READ_AT, observationDate: DAY, ...rest }
}

const overOfz = (riskFreeRate: string, points: string) =>
  ({ basis: 'RISK_FREE_BASIS_OFZ_SAME_TERM', riskFreeRate, points }) as const

const rates: YieldRate[] = [
  pool('demo-1', 'USDC', 'Ethereum', 'demo-lend', '1840000000', ['4.85'], { assetId: 'usd-coin' }),
  pool('demo-2', 'USDT', 'Ethereum', 'demo-lend', '960000000', ['5.3', '0.4'], { assetId: 'tether' }),
  pool('demo-3', 'USDS', 'Base', 'sample-savings', '410000000', ['3.75']),
  pool('demo-4', 'USDC', 'Arbitrum', 'example-vaults', '120000000', ['3.1', '9.4'], {
    assetId: 'usd-coin',
    marks: { mostlyRewards: true, unusuallyHigh: true },
  }),
  pool('demo-5', 'EURC', 'Base', 'demo-lend', '64000000', ['2.6'], { currency: 'EUR', premium: undefined }),
  pool('demo-6', 'USDC', 'Solana', 'sample-savings', '23000000', ['4.1', '0.9']),
  pool('demo-7', 'dETH', 'Ethereum', 'demo-staking', '5200000000', ['2.9'], { ...COIN, assetId: 'ethereum' }),
  pool('demo-8', 'dSOL', 'Solana', 'demo-staking', '780000000', ['6.2', '0.5'], { ...COIN, assetId: 'solana' }),
  treasury('DGS3MO', 'US Treasury, 3 months', 91, TREASURY_3M),
  treasury('DGS2', 'US Treasury, 2 years', 730, '3.95'),
  treasury('DGS10', 'US Treasury, 10 years', 3652, '4.4'),
  rouble('YIELD_KIND_MONEY_MARKET', 'ruonia', 'RUONIA', '19.6', {
    source: 'cbr',
    readAt: '2026-06-15T09:30:00Z',
    observationDate: '2026-06-12',
    premium: { basis: 'RISK_FREE_BASIS_CBR_KEY_RATE', riskFreeRate: '20', points: '-0.4' },
  }),
  rouble('YIELD_KIND_OFZ', 'DEMO-OFZ-1', 'OFZ demo 1', '17.4', {
    premium: overOfz('17.4', '0'),
    bond: { termDays: 412, yieldToDate: '2027-08-03', maturityDate: '2027-08-03' },
  }),
  rouble('YIELD_KIND_OFZ', 'DEMO-OFZ-2', 'OFZ demo 2', '15.8', {
    premium: overOfz('15.8', '0'),
    bond: { termDays: 1840, yieldToDate: '2031-07-01', maturityDate: '2031-07-01' },
  }),
  rouble('YIELD_KIND_CORPORATE_BOND', 'DEMO-CORP-1', 'Demo Issuer A 01', '19.1', {
    premium: overOfz('17.3', '1.8'),
    bond: {
      termDays: 460,
      yieldToDate: '2027-09-20',
      offerDate: '2027-09-20',
      callDate: '2027-09-16',
      maturityDate: '2032-03-10',
      highPremium: false,
    },
  }),
  rouble('YIELD_KIND_CORPORATE_BOND', 'DEMO-CORP-2', 'Demo Issuer B 02', '25.2', {
    premium: overOfz('16.9', '8.3'),
    bond: { termDays: 700, yieldToDate: '2028-05-17', maturityDate: '2028-05-17', highPremium: true },
  }),
  rouble('YIELD_KIND_CORPORATE_BOND', 'DEMO-CORP-3', 'Demo Issuer C 03', '18.7', {
    bond: { maturityDate: '2029-02-14', termsUnconfirmed: true },
  }),
]

const answered = (source: string) => ({ source, available: true, readAt: READ_AT })

/** What the backend would answer for these kinds, with its size filter applied. */
export async function demoYieldRates(kinds: YieldKind[], minSizeUsd: string): Promise<GetYieldRatesResponse> {
  const min = minSizeUsd || DEFAULT_MIN_SIZE
  const wants = (...of: YieldKind[]) => of.some((k) => kinds.includes(k))
  return {
    rates: rates.filter(
      (r) => r.kind && kinds.includes(r.kind) && (!r.pool || Number(r.pool.sizeUsd) >= Number(min))
    ),
    groups: wants('YIELD_KIND_STABLECOIN') ? [{ kind: 'YIELD_KIND_STABLECOIN', count: 5, medianRate: '4.85' }] : [],
    sources: [
      ...(wants('YIELD_KIND_STABLECOIN', 'YIELD_KIND_LIQUID_STAKING') ? [answered('defillama')] : []),
      ...(wants('YIELD_KIND_US_TREASURY') ? [answered('fred')] : []),
      ...(wants('YIELD_KIND_MONEY_MARKET')
        ? [{ source: 'cbr', available: true, readAt: '2026-06-15T09:30:00Z', refreshFailed: true }]
        : []),
      ...(wants('YIELD_KIND_OFZ', 'YIELD_KIND_CORPORATE_BOND') ? [answered('tinvest'), answered('moex')] : []),
    ],
    minSizeUsd: min,
    ...(wants('YIELD_KIND_STABLECOIN', 'YIELD_KIND_LIQUID_STAKING') && {
      assetMatches: {
        assets: ['usd-coin', 'tether', 'ethereum', 'solana'].map((assetId) => ({
          assetId,
          kind: 'YIELD_ASSET_KIND_PLAIN' as const,
        })),
      },
    }),
  }
}

const calm = (poolId: string): YieldAlertCheck[] => [
  { poolId, kind: 'YIELD_ALERT_KIND_RATE_JUMP', state: 'YIELD_ALERT_STATE_ORDINARY' },
  { poolId, kind: 'YIELD_ALERT_KIND_OUTFLOW', state: 'YIELD_ALERT_STATE_ORDINARY' },
]

export const demoYieldAlerts: GetYieldAlertsResponse = {
  checkedOn: '2026-06-17',
  alerts: [
    {
      id: 'demo-alert-1',
      kind: 'YIELD_ALERT_KIND_OUTFLOW',
      poolId: 'demo-3',
      poolKind: 'YIELD_KIND_STABLECOIN',
      name: 'USDS',
      chain: 'Base',
      protocol: 'sample-savings',
      startedOn: '2026-06-16',
      lastCheckedOn: '2026-06-17',
      raisedAt: '2026-06-16T07:10:00Z',
      measure: { outflow: { change1dPercent: '-12.6', change7dPercent: '-17.9', measured: 'OUTFLOW_MEASURE_DEPOSITS' } },
    },
    {
      id: 'demo-alert-3',
      kind: 'YIELD_ALERT_KIND_OUTFLOW',
      poolId: 'demo-7',
      poolKind: 'YIELD_KIND_LIQUID_STAKING',
      name: 'dETH',
      chain: 'Ethereum',
      protocol: 'demo-staking',
      startedOn: '2026-06-02',
      endedOn: '2026-06-05',
      lastCheckedOn: '2026-06-05',
      measure: { outflow: { change1dPercent: '-11.2', change7dPercent: '-13.4', inCoins: true, measured: 'OUTFLOW_MEASURE_COINS' } },
      endedBecause: 'YIELD_ALERT_END_ORDINARY',
    },
    {
      id: 'demo-alert-2',
      kind: 'YIELD_ALERT_KIND_RATE_JUMP',
      poolId: 'demo-2',
      poolKind: 'YIELD_KIND_STABLECOIN',
      name: 'USDT',
      chain: 'Ethereum',
      protocol: 'demo-lend',
      startedOn: '2026-06-14',
      lastCheckedOn: '2026-06-17',
      raisedAt: '2026-06-14T07:10:00Z',
      measure: { rate: { baseRate: '5.5', meanRate: '3.6', points: '1.9' } },
    },
  ],
  checks: [
    ...calm('demo-1'),
    { poolId: 'demo-2', kind: 'YIELD_ALERT_KIND_RATE_JUMP', state: 'YIELD_ALERT_STATE_OVER_LIMIT' },
    { poolId: 'demo-2', kind: 'YIELD_ALERT_KIND_OUTFLOW', state: 'YIELD_ALERT_STATE_ORDINARY' },
    { poolId: 'demo-3', kind: 'YIELD_ALERT_KIND_RATE_JUMP', state: 'YIELD_ALERT_STATE_ORDINARY' },
    { poolId: 'demo-3', kind: 'YIELD_ALERT_KIND_OUTFLOW', state: 'YIELD_ALERT_STATE_OVER_LIMIT' },
    {
      poolId: 'demo-4',
      kind: 'YIELD_ALERT_KIND_RATE_JUMP',
      state: 'YIELD_ALERT_STATE_NOT_ENOUGH_DATA',
      reason: "fewer than 25 days on record, and the source's own mean includes rewards",
    },
    { poolId: 'demo-4', kind: 'YIELD_ALERT_KIND_OUTFLOW', state: 'YIELD_ALERT_STATE_ORDINARY' },
    ...calm('demo-5'),
    ...calm('demo-7'),
    {
      poolId: 'demo-8',
      kind: 'YIELD_ALERT_KIND_RATE_JUMP',
      state: 'YIELD_ALERT_STATE_NOT_ENOUGH_DATA',
      reason: "fewer than 25 days on record, and the source's own mean includes rewards",
    },
    {
      poolId: 'demo-8',
      kind: 'YIELD_ALERT_KIND_OUTFLOW',
      state: 'YIELD_ALERT_STATE_NOT_ENOUGH_DATA',
      reason: 'fewer than 7 days on record',
    },
  ],
}
