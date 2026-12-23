'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useBurn, useSetManualBurn } from '@/hooks/use-burn'
import type { GetBurnResponse } from '@/lib/api/backend-types'
import { BURN_WINDOW_MONTHS, burnProblem, money, type BurnProblem, type ManualBurn } from '@/lib/burn'
import { DEMO_MODE } from '@/lib/config/data-source'

const DEFAULT_CURRENCY = 'USD'

/**
 * The monthly spending the runway divides by. The backend observes one itself;
 * a figure set here replaces it until it is cleared. Both stay on screen, so it
 * is plain which one applies and what the other says.
 */
export function MonthlyBurn() {
  const { data: burn, isLoading, error } = useBurn()
  const write = useSetManualBurn()
  // What the person typed; until then the fields show what is stored.
  const [draft, setDraft] = useState<ManualBurn | null>(null)
  const [problem, setProblem] = useState<BurnProblem>()

  const shown = draft ?? {
    amount: burn?.manualAmount ?? '',
    currency: burn?.manualCurrency || DEFAULT_CURRENCY,
  }

  const invalid = (field: keyof ManualBurn) => ({
    'aria-invalid': problem?.field === field,
    'aria-describedby': problem?.field === field ? 'burn-problem' : undefined,
  })

  function edit(change: Partial<ManualBurn>) {
    setProblem(undefined)
    setDraft({ ...shown, ...change })
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = { amount: shown.amount.trim(), currency: shown.currency.trim() }
    const wrong = burnProblem(next)
    setProblem(wrong)
    if (!wrong) write.mutate(next, { onSuccess: () => setDraft(null) })
  }

  function clear() {
    setProblem(undefined)
    write.mutate(null, { onSuccess: () => setDraft(null) })
  }

  return (
    <section className="space-y-4" aria-labelledby="monthly-burn">
      <div>
        <h2 id="monthly-burn" className="text-lg font-semibold text-foreground">
          Monthly burn
        </h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          What you spend a month; the runway tile divides your liquid money by it. The observed figure is worked out
          for you from your recorded outflows. A figure set by hand replaces it until you clear it.
        </p>
      </div>

      {isLoading ? (
        <div className="h-24 max-w-2xl animate-pulse rounded-lg bg-muted" />
      ) : error || !burn ? (
        <p role="alert" className="text-sm text-ge-attention">
          Current figures unavailable: {error?.message || 'no answer from the backend'}
        </p>
      ) : (
        <Figures burn={burn} />
      )}

      <form onSubmit={submit} className="space-y-2">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="burn-amount">Amount a month</Label>
            <Input
              id="burn-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="2500"
              className="w-40"
              value={shown.amount}
              onChange={(e) => edit({ amount: e.target.value })}
              disabled={DEMO_MODE || isLoading}
              {...invalid('amount')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="burn-currency">Currency</Label>
            <Input
              id="burn-currency"
              autoComplete="off"
              className="w-24"
              value={shown.currency}
              onChange={(e) => edit({ currency: e.target.value })}
              disabled={DEMO_MODE || isLoading}
              {...invalid('currency')}
            />
          </div>
          <Button type="submit" disabled={DEMO_MODE || isLoading || write.isPending}>
            {write.isPending ? 'Saving…' : 'Set by hand'}
          </Button>
          {/* Also when the figures did not load: a stored value the backend
              cannot read fails that call, and clearing it is the way out. */}
          {(burn?.manualAmount || error) && (
            <Button
              type="button"
              variant="outline"
              onClick={clear}
              disabled={DEMO_MODE || write.isPending}
            >
              Clear, use observed
            </Button>
          )}
        </div>
        {(problem || write.error) && (
          <p id="burn-problem" role="alert" className="text-sm text-destructive">
            {problem?.message ?? `Could not save: ${write.error!.message}`}
          </p>
        )}
        {DEMO_MODE && <p className="text-sm text-muted-foreground">Demo data; setting a figure needs a backend.</p>}
      </form>
    </section>
  )
}

function Figures({ burn }: { burn: GetBurnResponse }) {
  const { manualAmount, manualCurrency, manualMonthlyValue, manualUnknownReason, valueDecimals } = burn
  // Figures are read in dollars, so one set in dollars has nothing to convert.
  const converted = manualCurrency?.toUpperCase() !== 'USD' && manualMonthlyValue
  return (
    <dl className="max-w-2xl divide-y divide-border rounded-lg border border-border">
      <Figure
        name="Observed"
        value={burn.observedMonthlyValue ? `${money(burn.observedMonthlyValue, valueDecimals)} a month` : 'Not known'}
        note={
          burn.observedMonthlyValue
            ? `Worked out for you, ${burn.coveredMonths ?? 0} of the last ${BURN_WINDOW_MONTHS} months covered`
            : burn.observedUnknownReason
        }
        used={burn.source === 'BURN_SOURCE_OBSERVED'}
      />
      <Figure
        name="Set by hand"
        value={manualAmount ? `${manualAmount} ${manualCurrency ?? ''} a month` : 'Not set'}
        note={
          manualUnknownReason
            ? `Cannot be used: ${manualUnknownReason}. The observed figure does not stand in for it.`
            : converted && `${money(converted, valueDecimals)} at today's rate`
        }
        used={burn.source === 'BURN_SOURCE_MANUAL'}
      />
    </dl>
  )
}

function Figure({ name, value, note, used }: { name: string; value: string; note?: string | false; used: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
      <dt className="flex items-center gap-2 text-muted-foreground">
        {name}
        {used && <span className="rounded border border-border px-1 text-xs text-foreground">in use</span>}
      </dt>
      <dd className="sm:text-right">
        <p className="font-medium tabular-nums text-foreground">{value}</p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </dd>
    </div>
  )
}
