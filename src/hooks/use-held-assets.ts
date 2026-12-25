'use client'

import { useMemo } from 'react'
import {
  holdingToDecimal,
  type Account,
  type Asset,
  type Holding,
  type Portfolio,
} from '@/lib/api/backend-types'
import { holdingPortfolio } from '@/lib/assets/valuation-status'
import type { PortfolioHolding } from '@/lib/types/portfolio-view'
import { useAssetsByIds } from './use-assets'
import { useInventory } from './use-inventory'
import { usePortfolio } from './use-portfolio'
import { inTotal } from '@/lib/portfolios/access'

/**
 * Whether an asset's positions count toward the total.
 *
 * "partial" is real: the same token can be counted in one account and excluded
 * by hand in another, and folding that into either word misstates one of them.
 * A position is out of the total either by its own flag or by sitting in a
 * portfolio flagged out of totals; HeldAsset counts the two apart.
 */
export type CountedState = 'counted' | 'partial' | 'excluded'

export interface HeldAsset {
  assetId: string
  /** Absent only if the catalogue lost the row a holding points at. */
  asset?: Asset
  symbol: string
  name: string
  /**
   * Sum over counted positions. Neither excluded amounts nor those in a
   * portfolio kept out of totals are added to it: the value beside it leaves
   * them out too.
   */
  quantity: number
  positions: number
  /** Excluded by the holding's own flag (by hand or by quarantine). */
  excludedPositions: number
  /**
   * Not excluded themselves, but in a portfolio flagged out of totals. A
   * position that is both is counted under excludedPositions only, the order
   * holdingStatus decides them in.
   */
  outOfTotalsPositions: number
  /** Names of the flagged portfolios those positions sit in. */
  outOfTotalsPortfolios: string[]
  state: CountedState
  accounts: Pick<Account, 'id' | 'name' | 'type'>[]
  chains: string[]
  /**
   * From the portfolio summary, the same numbers the portfolio pages print.
   * Absent for an asset with nothing counted: the summary never saw it.
   */
  value?: number
  percentage?: number
  change24h?: number
  /** Counted, but no price the backend was willing to use. */
  unpriced: boolean
  /** Some of the counted quantity has no such price, and the value is without it. */
  partlyUnpriced?: boolean
}

/** The rows useHeldAssets returns, from its loaded inputs. */
export function aggregateHeld(
  holdings: Holding[],
  assets: Asset[],
  accounts: Account[],
  portfolios: Portfolio[],
  summary: PortfolioHolding[]
): HeldAsset[] {
  const assetById = new Map(assets.map((a) => [a.id, a]))
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const portfolioById = new Map(portfolios.map((p) => [p.id, p]))
  const summaryById = new Map(summary.map((h) => [h.assetId, h]))

  const byAsset = new Map<string, HeldAsset>()
  for (const h of holdings) {
    const amount = holdingToDecimal(h.amount, h.decimals)
    // A zero row is a position that was sold: sync keeps it as a marker, and
    // listing it here would call it held.
    if (amount === 0) continue

    let row = byAsset.get(h.assetId)
    if (!row) {
      const asset = assetById.get(h.assetId)
      row = {
        assetId: h.assetId,
        asset,
        symbol: asset?.symbol ?? asset?.name ?? h.assetId,
        name: asset?.name ?? '',
        quantity: 0,
        positions: 0,
        excludedPositions: 0,
        outOfTotalsPositions: 0,
        outOfTotalsPortfolios: [],
        state: 'counted',
        accounts: [],
        chains: [],
        unpriced: false,
      }
      byAsset.set(h.assetId, row)
    }

    row.positions++
    const portfolio = holdingPortfolio(h, accountById, portfolioById)
    if (h.excluded) row.excludedPositions++
    else if (portfolio && !inTotal(portfolio)) {
      row.outOfTotalsPositions++
      if (!row.outOfTotalsPortfolios.includes(portfolio.name)) {
        row.outOfTotalsPortfolios.push(portfolio.name)
      }
    } else row.quantity += amount

    const account = accountById.get(h.accountId)
    if (account && !row.accounts.some((a) => a.id === account.id)) {
      row.accounts.push({ id: account.id, name: account.name, type: account.type })
    }
    if (h.chain && !row.chains.includes(h.chain)) row.chains.push(h.chain)
  }

  for (const row of byAsset.values()) {
    const out = row.excludedPositions + row.outOfTotalsPositions
    row.state = out === 0 ? 'counted' : out === row.positions ? 'excluded' : 'partial'
    const s = summaryById.get(row.assetId)
    if (s && row.state !== 'excluded') {
      row.unpriced = Boolean(s.unpriced)
      row.partlyUnpriced = s.partlyUnpriced
      if (!s.unpriced) {
        row.value = s.value
        row.percentage = s.percentage
        row.change24h = s.change24h
      }
    }
  }

  return [...byAsset.values()]
}

/**
 * Every asset the reader holds, across all portfolios, excluded positions
 * included — the view of the catalogue that is theirs.
 *
 * Values come from usePortfolio rather than being recomputed here: that summary
 * is what the portfolio pages show, and a second calculation is a second chance
 * for two pages to disagree about one position. What the summary drops — excluded
 * holdings, and every holding in a portfolio flagged out of totals — is added
 * back from the raw holdings list, without a value.
 */
export function useHeldAssets() {
  const inventory = useInventory()
  const { holdings, accounts, portfolios, complete } = inventory
  // The assets the reader holds and nothing else; the catalogue is searched,
  // never loaded (personal-1asm).
  const assetsQuery = useAssetsByIds(holdings?.map((h) => h.assetId))
  const summaryQuery = usePortfolio()

  const data = useMemo<HeldAsset[] | undefined>(() => {
    if (!complete || !holdings || !assetsQuery.data || !accounts || !portfolios) return undefined
    return aggregateHeld(holdings, assetsQuery.data, accounts, portfolios, summaryQuery.data?.holdings ?? [])
  }, [complete, holdings, accounts, portfolios, assetsQuery.data, summaryQuery.data])

  return {
    data,
    assets: assetsQuery.data,
    /** Backend total, the number the portfolio pages lead with. */
    totalValue: summaryQuery.data?.totalValue,
    /** Portfolios missing from that total. */
    notValued: summaryQuery.data?.notValued,
    isLoading: assetsQuery.isLoading || (!complete && !inventory.error),
    /** Values arrive later than the list; the list renders without them. */
    isValuing: summaryQuery.isLoading,
    error: assetsQuery.error ?? inventory.error,
  }
}
