'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { RunwayCard } from '@/components/dashboard/widgets/runway-widget'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useIncome, useSpending } from '@/hooks/use-cashflow'
import { useRunway } from '@/hooks/use-runway'
import { calendarPeriod, customPeriod, type Period, type PeriodUnit } from '@/lib/cashflow/period'
import { income, spending, spendingDoubts, spendingGaps, unreadIncome } from '@/lib/cashflow/view'
import { DEMO_MODE } from '@/lib/config/data-source'
import { IncomeSection, IncomeTile } from './income'
import { SpendingSection, SpendingTile } from './spending'

const ALL = 'all'
const UNITS: { value: PeriodUnit; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
  { value: 'custom', label: 'Custom' },
]

/**
 * What comes in, what goes out and how long the rest lasts. Income by month
 * leads; every sum has beside it what it leaves out.
 */
export function CashflowPage() {
  const [portfolio, setPortfolio] = useState(ALL)
  const [period, setPeriod] = useState(() => calendarPeriod('year', new Date()))
  const portfolioId = portfolio === ALL ? undefined : portfolio

  const incoming = useIncome(portfolioId, period)
  const outgoing = useSpending(period)
  const runway = useRunway()

  const earned = incoming.reports && income(incoming.reports)
  const spent = outgoing.data && spending(outgoing.data)
  const unread =
    incoming.health && unreadIncome(portfolioId, incoming.portfolios, incoming.accounts, incoming.health)

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-bold text-foreground">Cash flow</h1>
          {DEMO_MODE && <span className="text-xs text-muted-foreground">Demo · invented data</span>}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          What comes in, what goes out and how long the rest lasts. Each event is valued at the price of its own date.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!DEMO_MODE && (
          <Select value={portfolio} onValueChange={setPortfolio}>
            <SelectTrigger className="w-[14rem]" aria-label="Portfolio">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All portfolios</SelectItem>
              {incoming.portfolios.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <PeriodPicker period={period} onChange={setPeriod} />
        <span className="text-xs text-muted-foreground">Months are in UTC</span>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="min-w-0 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <IncomeTile period={period.label} data={earned} unread={unread?.length} error={incoming.error?.message} />
            <SpendingTile period={period.label} data={spent} error={outgoing.error?.message} />
          </div>
          <IncomeSection
            period={period.label}
            data={earned}
            unread={unread}
            unreadError={incoming.healthError}
            error={incoming.error?.message}
          />
          <SpendingSection
            period={period.label}
            data={spent}
            gaps={outgoing.data && spendingGaps(outgoing.data, runway.data?.burn)}
            doubts={outgoing.data && spendingDoubts(outgoing.data)}
            unreadKnown={runway.data?.burn !== undefined}
            error={outgoing.error?.message}
          />
        </div>
        {/* The card fills its parent; without one of its own it would run down the whole column. */}
        <div>
          <RunwayCard title="Runway" data={runway.data} loading={runway.isLoading} error={runway.error?.message} />
        </div>
      </div>
    </div>
  )
}

function PeriodPicker({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const [unit, setUnit] = useState<PeriodUnit>('year')
  const [days, setDays] = useState({ first: '', last: '' })

  function choose(next: PeriodUnit) {
    setUnit(next)
    if (next === 'custom') {
      // Starts as the period on screen, so nothing jumps until a day is changed.
      const last = new Date(Date.parse(period.to) - 1).toISOString()
      setDays({ first: period.from.slice(0, 10), last: last.slice(0, 10) })
    } else {
      onChange(calendarPeriod(next, new Date()))
    }
  }

  function pick(change: Partial<typeof days>) {
    const next = { ...days, ...change }
    setDays(next)
    const custom = customPeriod(next.first, next.last)
    if (custom) onChange(custom)
  }

  return (
    <>
      <Select value={unit} onValueChange={(v) => choose(v as PeriodUnit)}>
        <SelectTrigger className="w-[8rem]" aria-label="Period">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {UNITS.map((u) => (
            <SelectItem key={u.value} value={u.value}>
              {u.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {unit === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" aria-label="First day" className="w-[10rem]" value={days.first}
            onChange={(e) => pick({ first: e.target.value })} />
          <span className="text-sm text-muted-foreground">to</span>
          <Input type="date" aria-label="Last day" className="w-[10rem]" value={days.last}
            onChange={(e) => pick({ last: e.target.value })} />
          {!customPeriod(days.first, days.last) && (
            <span role="alert" className="text-xs text-destructive">
              The last day must not be before the first; {period.label} is shown
            </span>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label={`Previous ${unit}`}
            onClick={() => onChange(calendarPeriod(unit, new Date(period.from), -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span aria-live="polite" className="min-w-[7.5rem] text-center text-sm font-medium text-foreground">
            {period.label}
          </span>
          <Button variant="outline" size="icon" aria-label={`Next ${unit}`}
            onClick={() => onChange(calendarPeriod(unit, new Date(period.from), 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </>
  )
}
