'use client'

import { useState } from 'react'
import Link from 'next/link'
import { WidgetCard } from '@/components/macro'
import { useRunway } from '@/hooks/use-runway'
import type {
  GetBurnResponse,
  GetRunwayResponse,
  RunwayMonths,
  RunwayWithinBudgets,
  ValuationCoverage,
} from '@/lib/api/backend-types'
import { BURN_WINDOW_MONTHS, money } from '@/lib/burn'
import { SWAPS_ID, possibleSwapsInBurn } from '@/lib/cashflow/swaps'
import { transferLines } from '@/lib/cashflow/view'
import { DEMO_MODE } from '@/lib/config/data-source'
import type { WidgetProps } from '../widget-registry'

const MAX_NAMES = 5

export function RunwayWidget({ title }: WidgetProps) {
  const { data, isLoading, error } = useRunway()
  return <RunwayCard title={title} data={data} loading={isLoading} error={error?.message} />
}

/**
 * How many months the owner's liquid money lasts, and what that number leaves
 * out. Everything here is stated by the backend: the tile divides and sums
 * nothing, so it cannot disagree with the figure it explains.
 *
 * No colour carries meaning: red and green are for market moves, and a short
 * runway is not one.
 */
export function RunwayCard({
  title,
  data,
  loading,
  error,
  swapsListed = true,
}: {
  title: string
  data?: GetRunwayResponse
  loading?: boolean
  error?: string
  /** Whether there is a list of possible swaps to lead to. */
  swapsListed?: boolean
}) {
  return (
    <WidgetCard title={title} note={DEMO_MODE ? 'Demo data' : undefined} loading={loading}>
      {error !== undefined || !data ? (
        <p role="alert" className="text-sm" style={{ color: 'var(--ge-attention)' }}>
          Runway unavailable: {error || 'no answer from the backend'}
        </p>
      ) : (
        <RunwayBody data={data} swapsListed={swapsListed} />
      )}
    </WidgetCard>
  )
}

function RunwayBody({ data, swapsListed }: { data: GetRunwayResponse; swapsListed: boolean }) {
  const [expanded, setExpanded] = useState(false)
  // With no burn the known terms are all there is to read, so they cannot be
  // folded away.
  const pinned = data.months?.status === 'RUNWAY_STATUS_BURN_UNKNOWN'
  const within = data.withinBudgets
  const reason = pinned && data.burn?.observedUnknownReason

  return (
    <div className="space-y-3 text-sm">
      <div className={within ? 'grid grid-cols-2 gap-x-4' : undefined}>
        <div data-testid="runway-main" className="min-w-0">
          {within && <p className="text-xs text-muted-foreground">By what is spent</p>}
          <Length months={data.months} small={Boolean(within)} />
          <Lines items={reason ? [reason] : []} />
        </div>
        {within && (
          <div data-testid="runway-within" className="min-w-0">
            <p className="text-xs text-muted-foreground">If budgets are kept</p>
            <Length months={within.months} small />
            <Lines items={withinCost(within, data.valueDecimals)} />
          </div>
        )}
      </div>
      <Lines items={within?.notes ?? []} />

      <div className="text-muted-foreground tabular-nums">
        <p>stable only: {describeMonths(data.stableMonths, 'stable').text}</p>
        <p>without income: {describeMonths(data.monthsWithoutIncome, 'liquid').text}</p>
        <BurnLine burn={data.burn} swapsListed={swapsListed} />
      </div>

      {!pinned && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(v => !v)}
          className="text-xs underline underline-offset-2 hover:text-primary"
        >
          {expanded ? 'Hide the formula' : 'Show the formula'}
        </button>
      )}
      {(pinned || expanded) && <Formula data={data} />}

      <Footer data={data} />
    </div>
  )
}

function Length({ months, small }: { months: RunwayMonths | undefined; small?: boolean }) {
  const { text, detail, known } = describeMonths(months, 'liquid')
  return (
    <>
      <p className={known ? `${small ? 'text-xl' : 'text-3xl'} font-bold tabular-nums` : 'text-xl font-semibold'}>{text}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </>
  )
}

function withinCost({ monthlyValue, unbudgetedValue }: RunwayWithinBudgets, decimals: number | undefined): string[] {
  return [
    monthlyValue && `${money(monthlyValue, decimals)} a month`,
    // Raw digits: "0" is no spending outside budgets, which needs no line.
    unbudgetedValue && /[1-9]/.test(unbudgetedValue) && `${money(unbudgetedValue, decimals)} of it without a budget`,
  ].filter(isText)
}

/** One length in words. Only KNOWN with a number is ever shown as a number. */
function describeMonths(
  length: RunwayMonths | undefined,
  money: 'liquid' | 'stable'
): { text: string; detail?: string; known?: boolean } {
  switch (length?.status) {
    case 'RUNWAY_STATUS_KNOWN':
      return length.months
        ? { text: `${length.months} months`, known: true }
        : { text: 'Not stated', detail: 'The backend calls this length known but sent no number.' }
    case 'RUNWAY_STATUS_BURN_UNKNOWN':
      return { text: 'Burn unknown', detail: 'Without a monthly spending figure there is nothing to divide by.' }
    case 'RUNWAY_STATUS_INCOME_COVERS':
      return { text: 'Income covers spending', detail: 'The money does not run down while the income lasts.' }
    case 'RUNWAY_STATUS_ZERO_BURN':
      return {
        text: 'Burn is zero',
        detail: 'More often this is spending the ledger does not see than a life without any.',
      }
    case 'RUNWAY_STATUS_UNPRICED':
      return {
        text: `No price for any ${money} holding`,
        detail: 'The money is there, but its value is not known.',
      }
    case 'RUNWAY_STATUS_BEYOND_HORIZON':
      return { text: 'Too long to state', detail: 'What is left of the burn is too small to divide by.' }
    default:
      return {
        text: 'Not stated',
        detail: length?.status
          ? `The backend gave a reason this version does not know: ${length.status}`
          : 'The backend gave no reason.',
      }
  }
}

function percent(fraction: string): string {
  return `${(Number(fraction) * 100).toFixed(1)}%`
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

function isText(line: string | false | undefined): line is string {
  return !!line
}

const SOURCE_LABEL: Partial<Record<string, string>> = {
  BURN_SOURCE_OBSERVED: 'observed',
  BURN_SOURCE_UNKNOWN: 'unknown',
}

function sourceLabel(burn: GetBurnResponse | undefined): string {
  return SOURCE_LABEL[burn?.source ?? ''] ?? 'source not stated'
}

function leftOut(burn: GetBurnResponse): string[] {
  const transfers = transferLines(burn.transfersToOthers, burn.valueDecimals)
  return transfers ? [transfers.summary] : []
}

function BurnLine({ burn, swapsListed }: { burn?: GetBurnResponse; swapsListed: boolean }) {
  const swaps = possibleSwapsInBurn(burn)
  return (
    <div data-testid="runway-burn">
      <p>
        burn: {money(burn?.monthlyValue, burn?.valueDecimals)} a month{' '}
        <span className="rounded border border-border px-1 text-xs">{sourceLabel(burn)}</span>
      </p>
      {swaps && (
        <p className="text-xs">
          {swaps}
          {swapsListed && (
            <>. <Link href={`/cashflow#${SWAPS_ID}`} className="underline underline-offset-2 hover:text-primary">See the list</Link></>
          )}
        </p>
      )}
      {burn && <Lines items={leftOut(burn)} />}
    </div>
  )
}

function Formula({ data }: { data: GetRunwayResponse }) {
  const { burn, valueDecimals } = data
  return (
    <div data-testid="runway-formula" className="space-y-2 rounded-md border border-border p-3">
      <p className="text-xs text-muted-foreground">liquid / (burn − income)</p>
      <Term name="Liquid" value={money(data.liquidValue, valueDecimals)} doubts={liquidDoubts(data)} />
      <Term
        name={`Burn a month, ${sourceLabel(burn)}`}
        value={money(burn?.monthlyValue, burn?.valueDecimals)}
        doubts={burnDoubts(burn)}
      />
      <Term name="Income a month" value={money(data.monthlyIncomeValue, valueDecimals)} doubts={incomeDoubts(data)} />
    </div>
  )
}

function Term({ name, value, doubts }: { name: string; value: string; doubts: string[] }) {
  return (
    <div>
      <p className="flex justify-between gap-2">
        <span>{name}</span>
        <span className="font-medium tabular-nums">{value}</span>
      </p>
      <Lines items={doubts} />
    </div>
  )
}

function liquidDoubts({ coverage, liquidStableValue, liquidStableShare, valueDecimals }: GetRunwayResponse): string[] {
  const { unpricedCount = 0, staleCount = 0 } = coverage ?? {}
  return [
    liquidStableShare &&
      `${money(liquidStableValue, valueDecimals)} of it (${percent(liquidStableShare)}) is stable; the rest is at market price`,
    // Coverage spans all holdings, so how many of these are liquid is not known.
    unpricedCount > 0 && `${count(unpricedCount, 'holding')} without a price; any liquid one is missing here`,
    staleCount > 0 && `${count(staleCount, 'holding')} valued at an old quote`,
  ].filter(isText)
}

function burnDoubts(burn: GetBurnResponse | undefined): string[] {
  if (!burn) return ['The backend sent no burn']
  const unvalued = burn.unvalued ?? []
  const unvaluedEvents = unvalued.reduce((sum, u) => sum + (u.events ?? 0), 0)
  const symbols = unvalued.map(u => u.symbol).filter(isText).slice(0, MAX_NAMES)
  return [
    `${burn.coveredMonths ?? 0} of the last ${BURN_WINDOW_MONTHS} months are covered`,
    ...(burn.months ?? [])
      .filter(m => !m.covered && m.gaps?.length)
      .map(m => `${m.month ? monthOf(m.month) : 'A month'} left out: ${m.gaps!.join('; ')}`),
    burn.observedUnclassifiedShare &&
      Number(burn.observedUnclassifiedShare) > 0 &&
      `${money(burn.observedUnclassifiedValue, burn.valueDecimals)} (${percent(burn.observedUnclassifiedShare)}) is unclassified and may be transfers, not spending`,
    (burn.observedParEvents ?? 0) > 0 &&
      `${money(burn.observedParValue, burn.valueDecimals)} rests on stablecoins valued at par`,
    unvaluedEvents > 0 &&
      `${count(unvaluedEvents, 'outflow')} without a value, not included${symbols.length ? ` (${symbols.join(', ')})` : ''}`,
    ...(burn.unread ?? []).map(
      u => `Not read: ${u.accountName ?? u.accountId ?? 'an account'}${u.chain ? ` on ${u.chain}` : ''}${u.reason ? `, ${u.reason}` : ''}`
    ),
    ...(burn.warnings ?? []),
  ].filter(isText)
}

function incomeDoubts(data: GetRunwayResponse): string[] {
  const { incomeFrom, incomeTo, unvaluedIncomeEvents = 0 } = data
  // incomeTo is exclusive: the last month counted is the one before it.
  const period =
    incomeFrom && incomeTo
      ? ` from ${monthOf(incomeFrom)} to ${monthOf(new Date(Date.parse(incomeTo) - 1).toISOString())}`
      : ''
  return [
    `${money(data.incomeNetValue, data.valueDecimals)} net${period}, divided by 12; a month without income counts as zero`,
    unvaluedIncomeEvents > 0 &&
      `${count(unvaluedIncomeEvents, 'event')} not fully valued, so it may be too low or too high`,
  ].filter(isText)
}

/** The backend's months are UTC; a local zone west of it would name the one before. */
function monthOf(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function Footer({ data }: { data: GetRunwayResponse }) {
  const { valueDecimals, coverage, excludedCount = 0, unvaluedIncomeEvents = 0 } = data
  const lines = [
    `Locked: ${money(data.lockedValue, valueDecimals)}, staked, unbonding, locked or vesting`,
    `Unflagged: ${money(data.unflaggedValue, valueDecimals)}, the source does not say how soon it can be spent`,
    excludedCount > 0 &&
      `Excluded: ${count(excludedCount, 'holding')}, ${money(data.excludedValue, valueDecimals)}, also outside that sum`,
    unpricedLine(coverage),
    unvaluedIncomeEvents > 0 && `Income without a price: ${count(unvaluedIncomeEvents, 'event')}`,
  ].filter(isText)

  return (
    <div data-testid="runway-footer" className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
      <p>Not counted, of the {money(data.totalValue, valueDecimals)} you keep in your runway:</p>
      <Lines items={lines} />
      <Lines items={[...dateLines(coverage), ...(data.notes ?? [])]} />
    </div>
  )
}

function unpricedLine(coverage: ValuationCoverage | undefined): string | false {
  const total = coverage?.unpricedCount ?? 0
  if (total === 0) return false
  // The list is capped by the backend and may lack symbols, the count is not.
  const names = (coverage?.unpriced ?? []).map(u => u.symbol).filter(isText).slice(0, MAX_NAMES)
  const rest = total - names.length
  const named = names.length ? ` (${names.join(', ')}${rest > 0 ? ` and ${rest} more` : ''})` : ''
  return `Unpriced: ${count(total, 'holding')}${named}, in no value here`
}

function dateLines(coverage: ValuationCoverage | undefined): string[] {
  const { pricesAsOf, amountsAsOf, pricedCount = 0 } = coverage ?? {}
  return [
    pricesAsOf && `Oldest price: ${new Date(pricesAsOf).toLocaleString()}`,
    amountsAsOf
      ? `Oldest synced amount: ${new Date(amountsAsOf).toLocaleString()}`
      : pricedCount > 0 && 'No amount here comes from a sync',
  ].filter(isText)
}

function Lines({ items }: { items: string[] }) {
  if (items.length === 0) return null
  return (
    <ul className="space-y-0.5 text-xs text-muted-foreground tabular-nums">
      {items.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  )
}
