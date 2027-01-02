'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { RunwayCard } from '@/components/dashboard/widgets/runway-widget'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { BudgetBar } from '@/components/portfolio/budget-bar'
import { LostMarks } from '@/components/access/lost-marks'
import { useBurn } from '@/hooks/use-burn'
import { useIncome, useSpending, useSwapCandidates } from '@/hooks/use-cashflow'
import { useRunway } from '@/hooks/use-runway'
import { calendarPeriod, customPeriod, type Period, type PeriodUnit } from '@/lib/cashflow/period'
import { SWAPS_ID, possibleSwaps, spanText, swapSpan } from '@/lib/cashflow/swaps'
import { income, spending, spendingDoubts, spendingGaps, transferLines, unreadIncome } from '@/lib/cashflow/view'
import { inRunway, isShared, portfolioRefusal, sharedBy } from '@/lib/portfolios/access'
import { DEMO_MODE } from '@/lib/config/data-source'
import { IncomeSection, IncomeTile } from './income'
import { SpendingSection, SpendingTile } from './spending'
import { SwapsSection } from './swaps'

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
  // A backend without marks cannot tell the spending of one portfolio; it would
  // answer for all of them under this portfolio's name.
  const spendingOf = incoming.marksKnown ? portfolioId : undefined
  const outgoing = useSpending(spendingOf, period, incoming.loaded)
  const runway = useRunway()
  const portfolioBurn = useBurn(spendingOf, spendingOf !== undefined)
  const burn = spendingOf ? portfolioBurn.data : runway.data?.burn
  const chosen = incoming.portfolios.find((p) => p.id === portfolioId)
  // Chosen and closed since: whose it was is known no more, and nobody's health
  // answers for it.
  const closed = portfolioId !== undefined && incoming.loaded && !chosen
  const foreign = closed || (chosen !== undefined && isShared(chosen))
  const foreignInAll = !portfolioId && incoming.portfolios.some((p) => isShared(p) && inRunway(p))

  const earned = incoming.reports && income(incoming.reports)
  const spent = outgoing.data && spending(outgoing.data)
  // The health of accounts is their owner's to see.
  const unread =
    !foreign && incoming.health && unreadIncome(portfolioId, incoming.portfolios, incoming.accounts, incoming.health)

  // Only an owner can say that money is their own, whatever a guest may edit.
  const ownSwaps = !DEMO_MODE && incoming.loaded && !foreign
  const swaps = useSwapCandidates(period, ownSwaps)
  const swapsSpan = swapSpan(period, new Date())
  // An instance that does not search has an empty list, which says nothing.
  const swapsListed = ownSwaps && (swaps.data === undefined || Boolean(swaps.data?.searchEnabled))
  const inSpending = outgoing.data && possibleSwaps(outgoing.data.possibleSwaps, outgoing.data.valueDecimals)
  useScrollToSwaps(
    Boolean((earned || incoming.error) && (spent || outgoing.error) && (swaps.data !== undefined || swaps.error)) &&
      !runway.isLoading
  )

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

      {!DEMO_MODE && <LostMarks of={['runway']} />}

      <div className="flex flex-wrap items-center gap-2">
        {!DEMO_MODE && (
          <Select value={portfolio} onValueChange={setPortfolio}>
            <SelectTrigger className="w-[14rem]" aria-label="Portfolio">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{incoming.marksKnown ? 'All in my runway' : 'All portfolios'}</SelectItem>
              {closed && <SelectItem value={portfolio}>No longer open to you</SelectItem>}
              {incoming.portfolios.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {isShared(p) ? `${p.name} · ${sharedBy(p)}` : p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <PeriodPicker period={period} onChange={setPeriod} />
        <span className="text-xs text-muted-foreground">Months are in UTC</span>
      </div>

      {chosen && <BudgetBar portfolio={chosen} />}

      <div className="grid items-start gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="min-w-0 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <IncomeTile period={period.label} data={earned} unread={unread ? unread.length : undefined} error={refusal(incoming.error, portfolioId)} />
            <SpendingTile period={period.label} data={spent} swaps={inSpending} swapsListed={swapsListed} error={refusal(outgoing.error, spendingOf)} />
          </div>
          <IncomeSection
            period={period.label}
            data={earned}
            unread={unread || undefined}
            unreadError={foreign ? undefined : incoming.healthError}
            foreign={foreign ? 'all' : foreignInAll ? 'part' : undefined}
            error={refusal(incoming.error, portfolioId)}
          />
          <SpendingSection
            period={period.label}
            data={spent}
            whose={
              spendingOf
                ? 'Of this portfolio alone, the same for everybody who may see it.'
                : incoming.marksKnown
                  ? 'Of the portfolios you count in your runway and your accounts outside any.'
                  : 'All your accounts outside portfolios kept out of totals: spending belongs to no portfolio.'
            }
            transfers={outgoing.data && transferLines(outgoing.data.transfersToOthers, outgoing.data.valueDecimals)}
            gaps={outgoing.data && spendingGaps(outgoing.data, burn)}
            doubts={outgoing.data && spendingDoubts(outgoing.data)}
            unreadKnown={burn !== undefined}
            error={refusal(outgoing.error, spendingOf)}
          />
          {swapsListed && (
            <SwapsSection
              // What was said of a pair holds for the list it was in.
              key={spanText(swapsSpan)}
              span={swapsSpan}
              data={swaps.data ?? undefined}
              rereading={swaps.isFetching}
              onReread={() => void swaps.refetch()}
              counted={Boolean(inSpending || runway.data?.burn?.possibleSwaps?.events)}
              othersCounted={incoming.portfolios.some((p) => isShared(p) && inRunway(p))}
              error={swaps.error?.message}
            />
          )}
        </div>
        {/* The card fills its parent; without one of its own it would run down the whole column. */}
        <div>
          <RunwayCard title="Runway" data={runway.data} loading={runway.isLoading} error={runway.error?.message} swapsListed={swapsListed} />
        </div>
      </div>
    </div>
  )
}

const refusal = (error: Error | null | undefined, portfolioId: string | undefined) =>
  error ? (portfolioId ? portfolioRefusal(error) : error.message) : undefined

/** A link from another page lands before the list is there, and what is above it still grows. Once is enough. */
function useScrollToSwaps(settled: boolean) {
  const done = useRef(false)
  useEffect(() => {
    if (!settled || done.current) return
    done.current = true
    if (window.location.hash === `#${SWAPS_ID}`) document.getElementById(SWAPS_ID)?.scrollIntoView()
  }, [settled])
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
