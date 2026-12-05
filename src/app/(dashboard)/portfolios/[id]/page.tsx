'use client'

import { use } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  PortfolioValueHeader,
  PortfolioHeatmap,
  AllocationTargets,
  HoldingsTable,
} from '@/components/portfolio'
import { ExcludedHoldingsLine } from '@/components/portfolio/excluded-holdings-line'
import { HoldingsManager } from './components/holdings-manager'
import { PortfolioSettings } from './components/portfolio-settings'
import { PortfolioScopeProvider } from '@/lib/portfolio-scope'
import { usePortfolio } from '@/hooks/use-portfolio'
import { getPortfolio } from '@/lib/api/portfolio-api'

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
    </div>
  )
}

export default function PortfolioDetailPage({ params }: PageProps) {
  const { id } = use(params)

  const { data: portfolio, isLoading, error } = useQuery({
    queryKey: ['portfolios', id],
    queryFn: () => getPortfolio(id),
  })

  if (isLoading) {
    return <p className="text-muted-foreground">Loading…</p>
  }

  if (error || !portfolio) {
    return (
      <div className="space-y-3">
        <p className="text-destructive">Portfolio not found.</p>
        <Button variant="outline" asChild>
          <Link href="/portfolios">← Back to Portfolios</Link>
        </Button>
      </div>
    )
  }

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
                {portfolio.excludedFromTotals && (
                  <span
                    className="ml-2 inline-flex items-center rounded-full px-2 py-0.5 align-middle text-xs font-normal bg-secondary text-secondary-foreground"
                    title="Its value is not added to the All portfolios total"
                  >
                    not in totals
                  </span>
                )}
              </h1>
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
            <TabsTrigger value="holdings">Holdings</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6 pt-4">
            <PortfolioHeatmap header={<PortfolioValueHeader showExcluded={false} />} />
            <AllocationTargets />
            <div>
              <h2 className="text-lg font-medium text-foreground mb-4">Holdings</h2>
              <HoldingsTable />
            </div>
          </TabsContent>

          <TabsContent value="holdings" className="pt-4">
            <HoldingsManager portfolioId={id} />
          </TabsContent>

          <TabsContent value="settings" className="pt-4">
            <PortfolioSettings portfolio={portfolio} />
          </TabsContent>
        </Tabs>
      </div>
    </PortfolioScopeProvider>
  )
}
