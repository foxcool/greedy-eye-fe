'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAsset } from '@/hooks/use-assets'
import { useSetBudget } from '@/hooks/use-budget'
import type { Portfolio } from '@/lib/api/backend-types'
import { budgetProblem, moneyIn, type BudgetProblem } from '@/lib/budget'
import { isMissingCall, mayEdit } from '@/lib/portfolios/access'

const DEFAULT_CURRENCY = 'USD'

/** What the portfolio is meant to spend in a month; a viewer reads it, the owner and an editor change it. */
export function BudgetSettings({ portfolio }: { portfolio: Portfolio }) {
  const { budgetAmount: amount, budgetCurrencyAssetId: currencyId } = portfolio
  const currency = useAsset(currencyId)
  // A backend without budgets sends none, which looks like a portfolio without
  // one. Budgets came to it together with marks.
  if (!amount && !portfolio.marks) return null

  const symbol = currency.data?.symbol || currency.data?.name
  return (
    <section className="space-y-3" aria-labelledby="budget">
      <div>
        <h3 id="budget" className="text-sm font-medium text-foreground">Monthly budget</h3>
        <p className="text-sm text-muted-foreground">
          What this portfolio is meant to spend in a month. A guide, not a limit. It counts money leaving the accounts,
          not purchases.
        </p>
      </div>
      {currency.error && (
        <p role="alert" className="text-sm text-destructive">
          The currency of the budget could not be read: {currency.error.message}
        </p>
      )}
      {!mayEdit(portfolio) ? (
        <p className="text-sm text-foreground">{amount ? `${moneyIn(amount, symbol)} a month` : 'No budget is set.'}</p>
      ) : currency.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <BudgetForm portfolio={portfolio} symbol={symbol} />
      )}
    </section>
  )
}

function BudgetForm({ portfolio, symbol }: { portfolio: Portfolio; symbol?: string }) {
  const { budgetAmount: stored, budgetCurrencyAssetId: currencyId } = portfolio
  const write = useSetBudget(portfolio.id)
  // What the person typed; until then the fields show what is stored.
  const [draft, setDraft] = useState<{ amount?: string; currency?: string }>({})
  const [problem, setProblem] = useState<BudgetProblem>()
  const amount = draft.amount ?? stored ?? ''
  const currency = draft.currency ?? (stored ? (symbol ?? '') : DEFAULT_CURRENCY)

  const invalid = (field: BudgetProblem['field']) => ({
    'aria-invalid': problem?.field === field,
    'aria-describedby': problem?.field === field ? 'budget-problem' : undefined,
  })

  function edit(change: typeof draft) {
    setProblem(undefined)
    write.reset()
    setDraft({ ...draft, ...change })
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = { amount: amount.trim(), currency: currency.trim() }
    const wrong = budgetProblem(next)
    setProblem(wrong)
    if (wrong) return
    // Several assets may share a symbol, so an unchanged currency goes by its id.
    const same = currencyId && next.currency.toLowerCase() === symbol?.toLowerCase()
    write.mutate(
      { monthlyAmount: next.amount, currency: same ? currencyId : next.currency },
      { onSuccess: () => setDraft({}) }
    )
  }

  function remove() {
    setProblem(undefined)
    write.mutate(null, { onSuccess: () => setDraft({}) })
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="budget-amount">Amount a month</Label>
          <Input
            id="budget-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="2500"
            className="w-40"
            value={amount}
            onChange={(e) => edit({ amount: e.target.value })}
            {...invalid('amount')}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="budget-currency">Currency</Label>
          <Input
            id="budget-currency"
            autoComplete="off"
            className="w-24"
            value={currency}
            onChange={(e) => edit({ currency: e.target.value })}
            {...invalid('currency')}
          />
        </div>
        <Button type="submit" size="sm" disabled={write.isPending}>
          {write.isPending ? 'Saving…' : stored ? 'Save budget' : 'Set budget'}
        </Button>
        {stored && (
          <Button type="button" size="sm" variant="outline" onClick={remove} disabled={write.isPending}>
            Remove budget
          </Button>
        )}
      </div>
      {(problem || write.error) && (
        <p id="budget-problem" role="alert" className="text-sm text-destructive">
          {problem?.message ??
            (isMissingCall(write.error) ? 'This server does not keep budgets yet.' : `Could not save: ${write.error!.message}`)}
        </p>
      )}
    </form>
  )
}
