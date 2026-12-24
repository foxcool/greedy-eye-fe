'use client'

import { useSetPortfolioMarks } from '@/hooks/use-portfolio-access'
import type { Portfolio } from '@/lib/api/backend-types'
import { inRunway, inTotal } from '@/lib/portfolios/access'

const MARKS = [
  { mark: 'inTotal', label: 'In my total', reads: inTotal },
  { mark: 'inRunway', label: 'In my runway', reads: inRunway },
] as const

/** Where a portfolio counts for the reader. Theirs alone: nobody else's figures move. */
export function MarksControl({ portfolio, compact }: { portfolio: Portfolio; compact?: boolean }) {
  const set = useSetPortfolioMarks()
  return (
    <div className={compact ? 'flex flex-col gap-1 whitespace-nowrap' : 'flex flex-wrap gap-x-6 gap-y-2'}>
      {MARKS.map(({ mark, label, reads }) => (
        <label key={mark} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            // Named in full in the list, where one label repeats on every row.
            aria-label={compact ? `${label}: ${portfolio.name}` : undefined}
            checked={reads(portfolio)}
            disabled={set.isPending}
            onChange={(e) => set.mutate({ id: portfolio.id, [mark]: e.target.checked })}
          />
          {label}
        </label>
      ))}
    </div>
  )
}
