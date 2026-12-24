import type { Portfolio } from '@/lib/api/backend-types'
import { inRunway, inTotal, isShared, levelLabel, sharedBy } from '@/lib/portfolios/access'

const Badge = ({ title, children }: { title?: string; children: React.ReactNode }) => (
  <span
    title={title}
    className="inline-flex items-center whitespace-nowrap rounded-full bg-secondary px-2 py-0.5 text-xs font-normal text-secondary-foreground"
  >
    {children}
  </span>
)

/** Whose a portfolio is and what the reader may do with it. Nothing on one's own. */
export function SharedBadge({ portfolio }: { portfolio: Portfolio }) {
  if (!isShared(portfolio)) return null
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      <Badge>{sharedBy(portfolio)}</Badge>
      <Badge>{levelLabel(portfolio.access)}</Badge>
    </span>
  )
}

/** What a portfolio is left out of. */
export function LeftOutBadge({ portfolio }: { portfolio: Portfolio }) {
  const [total, runway] = [inTotal(portfolio), inRunway(portfolio)]
  if (total && runway) return null
  if (!portfolio.marks) return <Badge title="Its value is not added to the All portfolios total">not in totals</Badge>
  return <Badge>{total ? 'not in my runway' : runway ? 'not in my total' : 'not in my total or runway'}</Badge>
}
