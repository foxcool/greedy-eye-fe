import type { QueryClient } from '@tanstack/react-query'

/**
 * Refresh every read made of positions, after a write that adds, changes, moves
 * or removes one: the holdings lists, the portfolio summary with its coverage,
 * the map, which linked groups also take their value from, and the payouts, which
 * are counted by the quantity held. The runway is not
 * here because it asks on every mount (see use-runway.ts).
 */
export function invalidatePositionReads(qc: QueryClient): void {
  for (const key of ['holdings', 'portfolio', 'heatmap', 'payouts']) {
    qc.invalidateQueries({ queryKey: [key] })
  }
}
