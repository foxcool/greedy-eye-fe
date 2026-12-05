import Link from 'next/link'
import { formatCurrency } from '@/lib/mocks'
import type { ExcludedHoldings } from '@/lib/types/portfolio-view'

/** Where the reader goes to see, and contest, what the scorer kept out. */
const QUARANTINE_HREF = '/assets?tab=review'

/**
 * The part of the wallet a total leaves out, said under that total.
 *
 * Unlike an unpriced row, an excluded holding has a value the backend knows and
 * chose not to add, so the total is short by a known amount. Saying nothing let
 * the number silently diverge from the wallet. Hidden when nothing was left out.
 */
export function ExcludedHoldingsLine({ excluded }: { excluded?: ExcludedHoldings }) {
  if (!excluded || excluded.count <= 0) return null
  const noun = excluded.count === 1 ? 'position' : 'positions'
  return (
    <p className="text-xs text-muted-foreground mt-1 tabular-nums">
      <Link
        href={QUARANTINE_HREF}
        className="underline underline-offset-2 hover:text-primary"
        title="Kept out of the total: quarantined or excluded holdings"
      >
        {excluded.count} {noun}, {formatCurrency(excluded.value)} excluded
      </Link>
    </p>
  )
}
