'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useGiveUpAccess } from '@/hooks/use-portfolio-access'
import type { Portfolio } from '@/lib/api/backend-types'
import { LEVELS, levelLabel, sharedBy } from '@/lib/portfolios/access'

/** A guest's own access: what it is, and the way out of it. */
export function MyAccess({ portfolio, onGivenUp }: { portfolio: Portfolio; onGivenUp: () => void }) {
  const giveUp = useGiveUpAccess(onGivenUp)
  const [confirming, setConfirming] = useState(false)
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-medium text-foreground">Your access</h3>
        <p className="text-sm text-muted-foreground">
          {sharedBy(portfolio)}. {levelLabel(portfolio.access)}. {LEVELS.find((l) => l.value === portfolio.access)?.means}{' '}
          Everything else is its owner&apos;s to change.
        </p>
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">You will need a new code to come back.</p>
          <Button
            variant="destructive"
            size="sm"
            disabled={giveUp.isPending}
            onClick={() => giveUp.mutate(portfolio.id)}
          >
            {giveUp.isPending ? 'Giving up…' : 'Confirm'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
          Give up access
        </Button>
      )}
    </section>
  )
}
