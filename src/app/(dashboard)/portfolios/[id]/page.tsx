'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  PortfolioValueHeader,
  PortfolioHeatmap,
  AllocationTargets,
  HoldingsTable,
} from '@/components/portfolio'
import { ExcludedHoldingsLine, NotValuedLine } from '@/components/portfolio/excluded-holdings-line'
import { BudgetBar } from '@/components/portfolio/budget-bar'
import { HoldingsManager } from './components/holdings-manager'
import { PortfolioSettings } from './components/portfolio-settings'
import { PortfolioScopeProvider } from '@/lib/portfolio-scope'
import { usePortfolio } from '@/hooks/use-portfolio'
import { getPortfolio } from '@/lib/api/portfolio-api'
import { LeftOutBadge, SharedBadge } from '@/components/access/access-badge'
import { useReadablePortfolios } from '@/hooks/use-portfolio-access'
import { isNotFound, isShared } from '@/lib/portfolios/access'

interface PageProps {
  params: Promise<{ id: string }>
}

// Header total, sourced from the same client calculation as the summary card,
// holdings table, and chart — so every total on the page agrees.
function ScopedTotalValue() {
  const { data: portfolio, isLoading, isFetching } = usePortfolio()
  const total = portfolio?.totalValue
  return (
    <div className="text-left sm:text-right">
      <p className="text-xs text-muted-foreground mb-0.5">Total value</p>
      {/* Dim while a background refetch is in flight so a stale value is obvious. */}
      <p className={`text-2xl font-bold tabular-nums transition-opacity ${isFetching ? 'opacity-50' : ''}`}>
        {isLoading || total === undefined
          ? '…'
          : `$${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
      </p>
      {/* Here rather than in the Overview header: this total stays on every tab. */}
      <ExcludedHoldingsLine excluded={portfolio?.excluded} />
      <NotValuedLine names={portfolio?.notValued} />
    </div>
  )
}

export default function PortfolioDetailPage({ params }: PageProps) {
  const { id } = use(params)

  const { data: found, isLoading, error } = useQuery({
    queryKey: ['portfolios', id],
    queryFn: () => getPortfolio(id),
  })
  const [left, setLeft] = useState<string>()
  // Not there for the page is not there for the list: whatever counts it is wrong too.
  const refused = isNotFound(error)
  // Only that list: reading this portfolio again would be refused again, for ever.
  const qc = useQueryClient()
  useEffect(() => {
    if (refused) void qc.invalidateQueries({ queryKey: ['portfolios', 'shared'] })
  }, [refused, qc])
  // The marks come with the list only.
  const { data: readable } = useReadablePortfolios()
  const portfolio = found && { ...found, marks: readable?.find((p) => p.id === id)?.marks }

  if (left) {
    return (
      <div className="space-y-3">
        <p>{left}</p>
        <Button variant="outline" asChild>
          <Link href="/portfolios">← Back to Portfolios</Link>
        </Button>
      </div>
    )
  }

  if (isLoading) {
    return <p className="text-muted-foreground">Loading…</p>
  }

  if (error || !portfolio) {
    const missing = !error || isNotFound(error)
    return (
      <div className="space-y-3">
        <p className="text-destructive">{missing ? 'Portfolio not found.' : 'The portfolio could not be read.'}</p>
        <p className="max-w-xl text-sm text-muted-foreground">
          {missing
            ? 'It does not exist, or it is not open to you. If somebody shared it with you, they may have withdrawn your access: ask them for a new code.'
            : `${error.message}. It may work again in a while.`}
        </p>
        <Button variant="outline" asChild>
          <Link href="/portfolios">← Back to Portfolios</Link>
        </Button>
      </div>
    )
  }

  const shared = isShared(portfolio)
  return (
    <PortfolioScopeProvider portfolioId={id}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/portfolios">←</Link>
            </Button>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold break-words">
                {portfolio.name}
              </h1>
              <div className="flex flex-wrap gap-1 empty:hidden">
                <SharedBadge portfolio={portfolio} />
                {readable && <LeftOutBadge portfolio={portfolio} />}
              </div>
              {portfolio.description && (
                <p className="text-sm text-muted-foreground">{portfolio.description}</p>
              )}
            </div>
          </div>
          <ScopedTotalValue />
        </div>

        <Tabs defaultValue="overview">
          <TabsList className="max-w-full overflow-x-auto">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            {/* That tab edits positions, which are the owner's; a guest reads them in Overview. */}
            {!shared && <TabsTrigger value="holdings">Holdings</TabsTrigger>}
            <TabsTrigger value="settings">Settings</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6 pt-4">
            <BudgetBar portfolio={portfolio} />
            <PortfolioHeatmap header={<PortfolioValueHeader showExcluded={false} />} />
            <AllocationTargets />
            <div>
              <h2 className="text-lg font-medium text-foreground mb-4">Holdings</h2>
              <HoldingsTable />
            </div>
          </TabsContent>

          {!shared && (
            <TabsContent value="holdings" className="pt-4">
              <HoldingsManager portfolioId={id} />
            </TabsContent>
          )}

          <TabsContent value="settings" className="pt-4">
            <PortfolioSettings portfolio={portfolio} marksPending={!readable} onLeft={setLeft} />
          </TabsContent>
        </Tabs>
      </div>
    </PortfolioScopeProvider>
  )
}
