import { sumQuantities, type Asset, type GetHeatmapResponse, type Holding } from '@/lib/api/backend-types'

export interface GroupPosition {
  /** Exact decimal string in asset units; a link is 1:1, so rows add up. */
  quantity: string
  holdings: number
  /** Holdings of the group kept out of totals, and so out of both figures. */
  excluded: number
  /** Sum over the priced rows; absent when no row has a price. */
  value?: number
  /** Assets held in the group with no usable price, each with its quantity. */
  unpriced: { assetId: string; quantity: string }[]
}

/**
 * Verdicts the backend keeps out of every total, whatever the holding's flag
 * says yet. Not `suspect`: that is a review state, and its value is in the total
 * and on the map.
 */
const NOT_IN_TOTALS = ['scam', 'impersonation']

/**
 * What the reader holds in a group of linked assets.
 *
 * The value is the balance map's own size per asset row, so it equals the
 * group's tile: each row at its own price, with the backend's rules for which
 * quotes are usable. The map draws nothing for an unpriced holding, so a held
 * asset missing from it is unpriced. `holdings` must leave out portfolios
 * excluded from totals, as the map does.
 */
export function groupPosition(
  holdings: Holding[],
  assets: Asset[],
  heatmap: GetHeatmapResponse | undefined
): GroupPosition {
  const verdicts = new Map(assets.map((a) => [a.id, a.identityVerdict ?? 'unknown']))
  const counted = holdings.filter(
    (h) => !h.excluded && !NOT_IN_TOTALS.includes(verdicts.get(h.assetId) ?? 'unknown')
  )

  const sizes = new Map<string, number>()
  for (const node of heatmap?.nodes ?? []) {
    for (const m of node.members ?? []) sizes.set(m.assetId, (sizes.get(m.assetId) ?? 0) + (m.size ?? 0))
  }

  const byAsset = new Map<string, Holding[]>()
  for (const h of counted) byAsset.set(h.assetId, [...(byAsset.get(h.assetId) ?? []), h])

  const priced = [...byAsset.keys()].filter((id) => sizes.has(id))
  return {
    quantity: sumQuantities(counted),
    holdings: counted.length,
    excluded: holdings.length - counted.length,
    value: priced.length > 0 ? priced.reduce((sum, id) => sum + sizes.get(id)!, 0) : undefined,
    unpriced: [...byAsset]
      .filter(([id]) => !sizes.has(id))
      .map(([assetId, rows]) => ({ assetId, quantity: sumQuantities(rows) }))
      // A sold-out row stays as a zero marker; it lacks no value.
      .filter((u) => u.quantity !== '0'),
  }
}

/** Thousands separators on an exact decimal string, every digit kept. */
export function formatExact(quantity: string): string {
  const [whole, fraction] = quantity.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fraction ? `${grouped}.${fraction}` : grouped
}
