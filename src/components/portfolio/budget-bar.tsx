'use client'

import { useBudgetMonth } from '@/hooks/use-budget'
import type { Portfolio } from '@/lib/api/backend-types'
import { budgetMonth, elapsed, isDollar, moneyIn } from '@/lib/budget'

/**
 * What a portfolio has spent of its monthly budget; nothing without a budget. No
 * colour carries meaning and nothing compares the bar with today's mark: money is
 * seen leaving the accounts, not being spent, and a withdrawal on the first of the
 * month fills the bar at once.
 */
export function BudgetBar({ portfolio }: { portfolio: Portfolio }) {
  return portfolio.budgetAmount && portfolio.budgetCurrencyAssetId ? (
    <Bar portfolio={portfolio} amount={portfolio.budgetAmount} />
  ) : null
}

function Bar({ portfolio, amount }: { portfolio: Portfolio; amount: string }) {
  const { month, asOf, report, symbol, error } = useBudgetMonth(portfolio)
  const known = !error && report && symbol ? budgetMonth(amount, report, isDollar(symbol)) : undefined
  const spent = known?.spent
  const show = (decimal: string) => moneyIn(decimal, symbol)

  return (
    <section aria-label="Budget" className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-medium text-foreground">
          Budget <span className="font-normal text-muted-foreground">{month.label}, UTC</span>
        </h2>
        {spent && <span className="font-medium tabular-nums text-foreground">{spent.percent}%</span>}
      </div>
      {error ? (
        <p role="alert" className="text-ge-attention">What is spent could not be read: {error.message}</p>
      ) : !known ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : (
        <>
          {spent && <Track percent={spent.percent} today={elapsed(month, asOf)} />}
          <p className="tabular-nums text-foreground">
            {spent
              ? `${show(spent.value)} of ${show(amount)} spent, ${show(spent.left)} ${spent.isOver ? 'over' : 'left'}`
              : `What is spent of ${show(amount)} is not known`}
          </p>
          <div className="space-y-1 text-xs text-muted-foreground tabular-nums empty:hidden">
            {(known.oneOff || known.unclassified) && (
              <p>
                {[
                  known.oneOff && `One-off, separate: ${show(known.oneOff)}`,
                  known.unclassified && `Unclassified, included: ${show(known.unclassified)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <Missing items={known.missing} />
            {known.priceless.map((line) => (
              <p key={line}>Not counted: {line}</p>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function Track({ percent, today }: { percent: number; today: number }) {
  const filled = Math.min(100, percent)
  const at = `${(today * 100).toFixed(1)}%`
  return (
    <div className="pb-4">
      <div className="relative">
        <div
          role="meter"
          aria-label="Spent of the budget"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={filled}
          aria-valuetext={`${percent}%`}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full bg-muted-foreground" style={{ width: `${filled}%` }} />
        </div>
        <div aria-hidden="true" className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: at }} />
        <span
          className="absolute top-3 -translate-x-1/2 text-xs text-muted-foreground"
          // Kept inside the card on the first and the last days.
          style={{ left: `clamp(1rem, ${at}, calc(100% - 1rem))` }}
        >
          today
        </span>
      </div>
    </div>
  )
}

function Missing({ items }: { items: string[] }) {
  if (items.length === 0) return null
  if (items.length === 1) return <p className="text-ge-attention">Not all is known: {items[0]}</p>
  return (
    <details>
      <summary className="cursor-pointer text-ge-attention">Not all is known: {items.length} reasons</summary>
      <ul className="mt-1 space-y-0.5">
        {items.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </details>
  )
}
