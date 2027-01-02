/**
 * The reader's own assets beside what the largest pools for the same coin pay.
 *
 * Amounts and rows are those of the map over everything in the reader's total. A
 * pool belongs to an asset only when the backend says so by contract: a ticker is
 * never compared, since anybody can mint one.
 */

import type { GetHeatmapResponse, HeatmapNode, YieldAlert, YieldAsset, YieldKind, YieldRate, YieldSource } from '@/lib/api/backend-types'
import { formatCurrency } from '@/lib/mocks/portfolio-utils'
import { emptyKindReason, isPoolKind, percent, partNote, silentSource, sortRates, YIELD_KINDS, type YieldsData } from './view'

const POOLS_PER_ASSET = 3
const POOL_KINDS = YIELD_KINDS.filter(isPoolKind)

export interface NowPart {
  text: string
  /** Set when the asset is in more than one state. */
  value?: number
}

export interface MyAsset {
  assetId: string
  label: string
  value: number
  now: NowPart[]
  /** Largest first, at most three. */
  pools: YieldRate[]
}

export interface MyYields {
  /** With a pool, or earning by themselves; largest first. */
  assets: MyAsset[]
  /** The others, largest first. */
  without: { assetId: string; label: string }[]
}

/** Why pools cannot be laid beside assets, or undefined when they can. */
export function cannotMatch(data: YieldsData): string | undefined {
  if (data.assetMatches) {
    const listed = data.rates.some((r) => r.pool)
    const down = data.sources.some((s) => s.source === 'defillama' && !s.available)
    return listed || !down ? undefined : `Pools: ${lowerFirst(emptyKindReason(POOL_KINDS[0], data))}`
  }
  const waiting = POOL_KINDS.some((k) => data.pending.includes(k))
  if (waiting) return 'Loading pools…'
  const failed = POOL_KINDS.map((k) => data.failed[k]).find(Boolean)
  if (failed) return `Pools unavailable: ${failed}`
  return 'This backend version does not say which coin a pool takes, so pools cannot be matched to your assets. The market list does not need it.'
}

export interface StaleNote {
  what: string
  why: string
}

/** What on the screen was read earlier and could not be read again. */
export function staleNotes(data: YieldsData, map: { data?: GetHeatmapResponse; error: Error | null }): StaleNote[] {
  const failed = (kinds: YieldKind[]) => kinds.map((k) => data.failed[k]).find(Boolean)
  const silent = (source: string) => data.sources.find((s) => s.source === source && s.available && s.refreshFailed)
  const notes: StaleNote[] = []
  const add = (what: string, error: string | undefined, source?: YieldSource) => {
    if (error) notes.push({ what, why: `Could not refresh the ${what}: ${error}. What is shown was read earlier.` })
    if (source) notes.push({ what, why: silentSource(source) })
  }
  if (data.assetMatches) add('pools', failed(POOL_KINDS), silent('defillama'))
  if (riskFreeRate(data) !== undefined) add('risk-free rate', failed(['YIELD_KIND_US_TREASURY']), silent('fred'))
  if (map.data) add('amounts', map.error?.message)
  return notes
}

/** That pools are missing because the source was not read in full. */
export function missingPools(data: YieldsData): string[] {
  if (!data.assetMatches) return []
  return data.sources.filter((s) => s.source === 'defillama').flatMap((s) => partNote(s) ?? [])
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

export function myYields(map: GetHeatmapResponse, data: YieldsData): MyYields {
  const matches = new Map((data.assetMatches?.assets ?? []).map((a) => [a.assetId, a]))
  const listed = sortRates(data.rates.filter((r) => r.pool && !r.notFound))
  const assets: MyAsset[] = []
  const without: MyYields['without'] = []

  const leaves = (map.nodes ?? [])
    .filter((n): n is HeatmapNode & { assetId: string } => Boolean(n.assetId) && isHeld(n))
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
  for (const leaf of leaves) {
    const label = leaf.label ?? leaf.assetId
    const earning = rowsOf(leaf).filter((row) => isBearing(matches.get(row.assetId)))
    const earned = new Set(earning.flatMap((row) => matches.get(row.assetId)?.poolIds ?? []))
    const pools = listed.filter((r) => r.pool?.assetId === leaf.assetId || earned.has(r.id))
    if (pools.length === 0 && earning.length === 0) {
      without.push({ assetId: leaf.assetId, label })
      continue
    }
    assets.push({
      assetId: leaf.assetId,
      label,
      value: leaf.size ?? 0,
      now: nowOf(leaf, matches, listed),
      pools: pools.slice(0, POOLS_PER_ASSET),
    })
  }
  return { assets, without }
}

const isBearing = (a?: YieldAsset) => a?.kind === 'YIELD_ASSET_KIND_YIELD_BEARING'

// A position that was closed stays on the map as a zero, and says nothing about the rest.
const isHeld = ({ size }: { size?: number }) => (size ?? 0) > 0

const rowsOf = (leaf: HeatmapNode & { assetId: string }) =>
  leaf.members?.length ? leaf.members.filter(isHeld) : [{ assetId: leaf.assetId, size: leaf.size }]

const NOT_KNOWN = 'not known'

// Money that cannot be spent now is never idle, and what it earns is not in the data.
const HELD_UP: Record<string, string> = {
  staked: 'staked, rate not known',
  unbonding: 'unbonding',
  locked: 'locked',
  vesting: 'vesting',
}

/**
 * Whether the money earns now. What is not known is said to be so, never idle.
 *
 * Each row speaks for itself: a deposit receipt linked to a dollar is not a plain
 * dollar, so the kind of the main asset is not carried over to the rows under it.
 */
function nowOf(leaf: HeatmapNode & { assetId: string }, matches: Map<string, YieldAsset>, listed: YieldRate[]): NowPart[] {
  const parts = new Map<string, number>()
  const add = (text: string, value = 0) => parts.set(text, (parts.get(text) ?? 0) + value)

  const rows = rowsOf(leaf)
  const isPlain = (row: { assetId: string }) => matches.get(row.assetId)?.kind === 'YIELD_ASSET_KIND_PLAIN'
  const earning = rows.filter((row) => isBearing(matches.get(row.assetId)))
  const others = rows.filter((row) => !earning.includes(row))
  for (const row of earning) {
    // Only of a pool still listed: an old record is not what the asset earns now.
    const rate = matches.get(row.assetId)?.poolIds?.map((id) => listed.find((r) => r.id === id)?.rate).find((r) => r !== undefined)
    add(rate === undefined ? 'earns, rate not known' : `earns ${percent(rate)}`, row.size)
  }

  // The states are of the whole asset, so they describe a row only when they agree.
  const states = (leaf.byLiquidity ?? []).filter(isHeld)
  if (states.length > 0 && states.every((s) => s.liquidity === 'liquid')) {
    for (const row of others) add(isPlain(row) ? 'idle' : NOT_KNOWN, row.size)
  } else if (earning.length > 0 || states.length === 0) {
    for (const row of others) add(NOT_KNOWN, row.size)
  } else {
    const liquid = others.every(isPlain) ? 'idle' : NOT_KNOWN
    for (const { liquidity, size } of states) {
      add(liquidity === 'liquid' ? liquid : (HELD_UP[liquidity ?? ''] ?? NOT_KNOWN), size)
    }
  }

  // Dust in another state would only blur the answer.
  const worth = [...parts].filter(([, value]) => value >= 0.5)
  const shown = (worth.length > 0 ? worth : [...parts]).sort((a, b) => b[1] - a[1])
  return shown.map(([text, value]) => (shown.length > 1 ? { text, value } : { text }))
}

export const nowText = (now: NowPart[]) =>
  now.map((p) => (p.value === undefined ? p.text : `${formatCurrency(p.value)} ${p.text}`)).join(', ')

/** "3.1–4.7%" over the pools shown for an asset. */
export function rateSpread(pools: YieldRate[]): string {
  const rates = pools.flatMap((r) => (r.rate === undefined ? [] : [Number(r.rate)]))
  if (rates.length === 0) return 'rate not stated'
  // 4.85 is stored a hair below itself and would round down.
  const [low, high] = [Math.min(...rates), Math.max(...rates)].map((r) => (r + 1e-9).toFixed(1))
  return low === high ? `${low}%` : `${low}–${high}%`
}

/** The 3-month US Treasury rate, which every dollar premium is measured from. */
export function riskFreeRate(data: YieldsData): string | undefined {
  const basis = (r: YieldRate) => r.premium?.basis === 'RISK_FREE_BASIS_US_TREASURY_3M'
  return data.rates.find((r) => basis(r) && r.premium?.riskFreeRate !== undefined)?.premium?.riskFreeRate
}

/** The names of the reader's assets that the pools of these events take or give out. */
export function touchedAssets(alerts: YieldAlert[], map: GetHeatmapResponse, data: YieldsData): string[] {
  const touched = alerts.flatMap((alert) => {
    const taken = data.rates.find((r) => r.id === alert.poolId)?.pool?.assetId
    const given = (data.assetMatches?.assets ?? []).filter((a) => a.poolIds?.includes(alert.poolId ?? ''))
    const ids = new Set([taken, ...given.map((a) => a.assetId)])
    return (map.nodes ?? [])
      .filter((n) => isHeld(n) && (ids.has(n.assetId) || n.members?.some((m) => isHeld(m) && ids.has(m.assetId))))
      .map((n) => n.label ?? n.id)
  })
  return [...new Set(touched)]
}
