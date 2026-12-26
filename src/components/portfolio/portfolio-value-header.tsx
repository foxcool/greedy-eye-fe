'use client'

import { usePortfolio } from '@/hooks/use-portfolio'
import { formatCurrency, formatPercentage, totalChange24h } from '@/lib/mocks'
import { WifiOff } from 'lucide-react'
import { ExcludedHoldingsLine, NotValuedLine } from './excluded-holdings-line'

// Chrome-less value block: total, 24h change and provenance meta, laid out to sit
// as the header band of another card (see HeatmapCard's `header` prop) rather than
// occupying a card of its own — a few lines of text do not deserve half a row.
//
// `showExcluded` is off only where the page already discloses the excluded
// holdings under a total that stays visible on every tab (the portfolio page).
export function PortfolioValueHeader({ showExcluded = true }: { showExcluded?: boolean } = {}) {
  const { data: portfolio, isLoading, error, isFetching } = usePortfolio()

  if (isLoading) {
    return (
      <div className="animate-pulse">
        <div className="h-4 w-32 bg-muted rounded mb-2" />
        <div className="h-9 w-48 bg-muted rounded" />
      </div>
    )
  }

  if (error || !portfolio) {
    return <p className="text-destructive">Failed to load portfolio</p>
  }

  const { change, leftOut, fellToZero } = totalChange24h(portfolio)
  const without = [
    // Below a tenth it is rounding, or prices renewed between two reads.
    change && leftOut >= 0.1 && `${leftOut.toFixed(1)}% of the total, whose change is not known`,
    fellToZero > 0 && `${fellToZero} ${fellToZero === 1 ? 'asset' : 'assets'} whose price fell to zero`,
  ].filter((part) => typeof part === 'string')

  return (
    <div className="min-w-0">
      <div className="text-sm text-muted-foreground mb-1">Total portfolio value</div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-3xl font-bold text-foreground tabular-nums">
          {formatCurrency(portfolio.totalValue)}
        </span>
        {/* Without the loss of what fell to zero it could even have the wrong sign. */}
        {change && fellToZero === 0 ? (
          <span className={`text-sm tabular-nums ${change.percentage >= 0 ? 'text-green-500' : 'text-red-500'}`}>
            {formatPercentage(change.percentage)} ({formatCurrency(change.value)}) 24h
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">— 24h</span>
        )}
        {without.map((part) => (
          <span key={part} className="text-xs text-muted-foreground tabular-nums">{`without ${part}`}</span>
        ))}
      </div>
      {showExcluded && <ExcludedHoldingsLine excluded={portfolio.excluded} />}
      {showExcluded && <NotValuedLine names={portfolio.notValued} />}

      {/* No coverage banner here on purpose. ADR-008 exists for one case: real
          money the system failed to value, the way a portfolio of live FinEx
          ETFs read $0.00. "Unpriced" is a poor stand-in for that set — on a
          synced wallet most unpriced rows are airdropped litter (100 billion
          HA138COM, 888,888 KICK), which is not a gap in the total, and saying
          "excludes 134 positions" both overstates the number and trains the eye
          to skip the one line that will matter when a real position falls out.
          The disclosure belongs here only once a holding can be told from
          litter — personal-6ae.3 adds that signal (arrived by sync, never
          bought, no cost basis). Until then it stays per-row in the holdings
          table, where a dash claims nothing. */}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground mt-2 tabular-nums">
        <span>{portfolio.holdings.length} assets</span>
        <span aria-hidden="true">•</span>
        <span>
          Updated{' '}
          {new Intl.DateTimeFormat(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }).format(portfolio.lastUpdated)}
        </span>
        {isFetching && (
          <span
            className="w-2 h-2 bg-blue-400 rounded-full animate-pulse"
            aria-hidden="true"
          />
        )}
        {/* Only demo is worth a badge. "Backend" marked the normal case, which
            needs no marking; what needs saying is when the numbers are fake. */}
        {portfolio.dataSource !== 'backend' && (
          <>
            <span aria-hidden="true">•</span>
            <span className="flex items-center gap-1" title="Demo data (mock prices)">
              <WifiOff size={12} aria-hidden="true" />
              Demo
            </span>
          </>
        )}
      </div>
    </div>
  )
}
