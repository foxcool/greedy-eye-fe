'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { PortfolioForm } from '../../components/portfolio-form'
import { BudgetSettings } from './budget-settings'
import { TargetAllocationEditor } from './target-allocation-editor'
import {
  useUpdatePortfolio,
  useDeletePortfolio,
  useSetPortfolioExcludedFromTotals,
} from '@/hooks/use-portfolios'
import { MarksControl } from '@/components/access/marks'
import { MyAccess } from '@/components/access/my-access'
import { PeopleSection } from '@/components/access/people-section'
import type { Portfolio } from '@/lib/api/backend-types'
import { isShared, mayEdit } from '@/lib/portfolios/access'

/** marksPending: whether the backend has marks is not known yet, so neither control is offered. */
export function PortfolioSettings({ portfolio, marksPending, onLeft }: {
  portfolio: Portfolio
  marksPending?: boolean
  /** The reader themselves deleted the portfolio or gave up the access, so its absence is no news to them. */
  onLeft?: (how: string) => void
}) {
  return isShared(portfolio) ? (
    <GuestSettings portfolio={portfolio} onLeft={onLeft} />
  ) : (
    <OwnerSettings portfolio={portfolio} marksPending={marksPending} onLeft={onLeft} />
  )
}

/** What a guest may change: where it counts for them, the budget and target shares with edit access, and their leaving. */
function GuestSettings({ portfolio, onLeft }: { portfolio: Portfolio; onLeft?: (how: string) => void }) {
  const router = useRouter()
  return (
    <div className="max-w-xl space-y-8">
      <MyAccess portfolio={portfolio} onGivenUp={() => {
          onLeft?.(`You gave up your access to “${portfolio.name}”.`)
          router.replace('/portfolios')
        }} />
      {portfolio.marks && <CountsSection portfolio={portfolio} />}
      <BudgetSettings portfolio={portfolio} />
      {mayEdit(portfolio) && <TargetsSection portfolioId={portfolio.id} />}
    </div>
  )
}

function CountsSection({ portfolio }: { portfolio: Portfolio }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-medium text-foreground">Where it counts</h3>
        <p className="text-sm text-muted-foreground">
          In your figures only; nobody else&apos;s change. The total is what you have, on the dashboard and the map of all
          holdings. The runway is made of liquid money, income and spending, so Cash flow goes by it too. On its own page
          the portfolio is always valued in full.
        </p>
      </div>
      <MarksControl portfolio={portfolio} />
    </section>
  )
}

function TargetsSection({ portfolioId }: { portfolioId: string }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-medium text-foreground">Target allocation</h3>
        <p className="text-sm text-muted-foreground">
          Set target proportions per asset. The remainder is held in USD.
        </p>
      </div>
      <TargetAllocationEditor portfolioId={portfolioId} />
    </section>
  )
}

function OwnerSettings({ portfolio, marksPending, onLeft }: {
  portfolio: Portfolio
  marksPending?: boolean
  onLeft?: (how: string) => void
}) {
  const router = useRouter()
  const update = useUpdatePortfolio()
  const remove = useDeletePortfolio(() => onLeft?.(`“${portfolio.name}” is deleted.`))
  const setExcluded = useSetPortfolioExcludedFromTotals()
  const [editOpen, setEditOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  return (
    <div className="max-w-xl space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium text-foreground">Details</h3>
          <p className="text-sm text-muted-foreground">Name and description.</p>
        </div>
        <dl className="rounded-lg border border-border divide-y divide-border">
          <div className="flex justify-between gap-4 px-4 py-3">
            <dt className="text-sm text-muted-foreground">Name</dt>
            <dd className="text-sm font-medium text-foreground">{portfolio.name}</dd>
          </div>
          <div className="flex justify-between gap-4 px-4 py-3">
            <dt className="text-sm text-muted-foreground">Description</dt>
            <dd className="text-sm text-foreground">{portfolio.description || '—'}</dd>
          </div>
        </dl>
        <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
          Edit details
        </Button>
      </section>

      {marksPending ? null : portfolio.marks ? (
        <CountsSection portfolio={portfolio} />
      ) : (
        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-medium text-foreground">Totals</h3>
            <p className="text-sm text-muted-foreground">
              A portfolio that models something rather than holds it — paper
              trading, a what-if — can be kept out of the figures that add
              portfolios together. On its own page it is still valued in full.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={portfolio.excludedFromTotals ?? false}
              disabled={setExcluded.isPending}
              onChange={(e) => setExcluded.mutate({ id: portfolio.id, excluded: e.target.checked })}
            />
            Keep out of All portfolios totals
          </label>
          {setExcluded.isError && (
            <p className="text-sm text-destructive">Could not save: {setExcluded.error.message}</p>
          )}
        </section>
      )}

      <BudgetSettings portfolio={portfolio} />

      <TargetsSection portfolioId={portfolio.id} />

      <PeopleSection portfolioId={portfolio.id} />

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium text-destructive">Danger zone</h3>
          <p className="text-sm text-muted-foreground">
            Deleting a portfolio is permanent.
          </p>
        </div>
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(portfolio.id, {
                  onSuccess: () => router.replace('/portfolios'),
                })
              }
            >
              {remove.isPending ? 'Deleting…' : 'Confirm delete'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
            Delete portfolio
          </Button>
        )}
      </section>

      <PortfolioForm
        open={editOpen}
        onOpenChange={setEditOpen}
        initial={portfolio}
        isLoading={update.isPending}
        onSubmit={(values) =>
          update.mutate(
            { id: portfolio.id, ...values },
            { onSuccess: () => setEditOpen(false) }
          )
        }
      />
    </div>
  )
}
