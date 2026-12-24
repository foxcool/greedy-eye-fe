'use client'

import { Button } from '@/components/ui/button'
import { useReadablePortfolios, useSetPortfolioMarks } from '@/hooks/use-portfolio-access'

/**
 * Portfolios the reader counted that do not count any more: their owner withdrew
 * the access, or gave it anew. The figures got smaller for that reason and not
 * because money was spent, so it is said until the reader takes it off.
 */
export function LostMarks({ of }: { of: ('total' | 'runway')[] }) {
  const { data, lostFromTotal, lostFromRunway } = useReadablePortfolios()
  const set = useSetPortfolioMarks()
  const total = new Set(of.includes('total') ? lostFromTotal : [])
  const runway = new Set(of.includes('runway') ? lostFromRunway : [])
  const lost = [...new Set([...total, ...runway])]
  if (lost.length === 0) return null

  return (
    <ul role="status" className="space-y-2 rounded-md border border-border bg-ge-attention-bg px-3 py-2 text-sm">
      {lost.map((id) => {
        const from = [total.has(id) && 'total', runway.has(id) && 'runway'].filter(Boolean).join(' and your ')
        const again = data?.find((p) => p.id === id)
        return (
          <li key={id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {again
                ? `“${again.name}” was opened to you anew, so it no longer counts in your ${from} until you mark it again.`
                : `A portfolio you counted in your ${from} is no longer open to you. What you see is over fewer portfolios than before.`}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={set.isPending}
              onClick={() =>
                set.mutate({
                  id,
                  ...(total.has(id) ? { inTotal: false } : {}),
                  ...(runway.has(id) ? { inRunway: false } : {}),
                })
              }
            >
              Got it
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
