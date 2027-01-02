import { useRef, useState } from 'react'
import { PlannedWriteDialog } from '@/components/planned-write-dialog'
import { Button } from '@/components/ui/button'
import { useConfirmSwap, usePlanSwap } from '@/hooks/use-cashflow'
import type { ListSwapCandidatesResponse, SwapArrival, SwapCandidate } from '@/lib/api/backend-types'
import { SWAPS_ID, amountText, delayText, placeText, planText, timeText, worthText } from '@/lib/cashflow/swaps'
import { Gaps } from './parts'

/**
 * Outflows that may have come back to the reader on another chain. Nothing is
 * shown when there is none and no sum beside speaks of any.
 */
export function SwapsSection({ span, data, counted, othersCounted, error }: {
  /** The days looked at, in words. */
  span: string
  data?: ListSwapCandidatesResponse
  /** Whether a sum on the page names possible swaps. */
  counted: boolean
  /** Whether portfolios of somebody else are in those sums. */
  othersCounted: boolean
  error?: string
}) {
  const [checked, setChecked] = useState<SwapCandidate>()
  const [done, setDone] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const candidates = data?.candidates ?? []
  const warnings = data?.warnings ?? []
  // Kept while a dialog is open, as a reread may take its row off the list, and
  // after it, to say what was done.
  if (!checked && !done && !error && candidates.length === 0 && !counted) return null

  return (
    <section id={SWAPS_ID} aria-label="Possible swaps" className="scroll-mt-32 md:scroll-mt-20 space-y-3">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-medium text-foreground outline-none">Possible swaps</h2>
        <p className="text-xs text-muted-foreground">
          Money that left one chain, while something of about the same worth reached another account or chain of yours
          within minutes. Spending that counts the account keeps it until you confirm. All your accounts, {span}.
        </p>
        <p role="status" className="text-sm text-foreground">{done}</p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">Possible swaps unavailable: {error}</p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          None left the accounts you own.{othersCounted && ' In a portfolio shared with you, its owner confirms them.'}
        </p>
      ) : (
        <ul aria-label="Possible swaps" className="divide-y divide-border rounded-lg border border-border">
          {candidates.map((c) => (
            <Candidate
              key={c.outflow.eventId}
              candidate={c}
              decimals={data.valueDecimals}
              onCheck={(button) => {
                returnTo.current = button
                setDone('')
                setChecked(c)
              }}
            />
          ))}
        </ul>
      )}
      <Gaps label="What may make the list wrong" items={warnings} />
      {checked && (
        <ConfirmSwapDialog
          // As last read: a refused write reads the list again under the dialog.
          candidate={candidates.find((c) => c.outflow.eventId === checked.outflow.eventId) ?? checked}
          decimals={data?.valueDecimals}
          onConfirmed={() => {
            // Its row is about to go, and the focus would go with it.
            returnTo.current = heading.current
            setDone(`Confirmed: ${amountText(checked.outflow)} is recorded as your own transfer.`)
            setChecked(undefined)
          }}
          onClose={() => setChecked(undefined)}
          onCloseAutoFocus={() => (returnTo.current?.isConnected ? returnTo.current : heading.current)?.focus()}
        />
      )}
    </section>
  )
}

function Candidate({ candidate, decimals, onCheck }: { candidate: SwapCandidate; decimals?: number; onCheck: (button: HTMLElement) => void }) {
  const { outflow, arrivals = [], arrivalLost } = candidate
  const likeliest = arrivals.find((a) => a.suggested)
  const others = arrivals.length - (likeliest ? 1 : 0)
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3 text-sm">
      <div className="min-w-0 flex-[1_1_15rem] space-y-1 [overflow-wrap:anywhere]">
        <p className="text-foreground">
          {amountText(outflow)} <span className="text-muted-foreground tabular-nums">({worthText(outflow, decimals)})</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {timeText(outflow)} from {placeText(outflow)}
        </p>
        {arrivalLost && (
          <p className="text-xs text-ge-attention">
            Confirmed before, but what it came back as is gone from the ledger. Not counted as spending.
          </p>
        )}
        {likeliest && <p className="text-xs text-foreground">Came back: <Arrival arrival={likeliest} decimals={decimals} /></p>}
        {others > 0 && (
          <p className="text-xs text-muted-foreground">
            {likeliest ? `${others} more may fit` : `${others} may fit, none stands out`}
          </p>
        )}
      </div>
      {arrivals.length > 0 && (
        <Button type="button" variant="outline" size="sm" aria-label={`Check ${amountText(outflow)}, ${timeText(outflow)}`} onClick={(e) => onCheck(e.currentTarget)}>
          Check
        </Button>
      )}
    </li>
  )
}

function Arrival({ arrival, decimals }: { arrival: SwapArrival; decimals?: number }) {
  return (
    <>
      {amountText(arrival.arrival)} ({worthText(arrival.arrival, decimals)}) to {placeText(arrival.arrival)}, {delayText(arrival)}
    </>
  )
}

/** Opens with the likeliest arrival planned; only the button beside the plan writes. */
function ConfirmSwapDialog({ candidate, decimals, onConfirmed, onClose, onCloseAutoFocus }: {
  candidate: SwapCandidate
  decimals?: number
  onConfirmed: () => void
  onClose: () => void
  onCloseAutoFocus: () => void
}) {
  const { outflow, arrivals = [] } = candidate
  const [arrivalId, setArrivalId] = useState(
    () => (arrivals.find((a) => a.suggested) ?? (arrivals.length === 1 ? arrivals[0] : undefined))?.arrival.eventId
  )
  const plan = usePlanSwap(outflow.eventId, arrivalId)
  const confirm = useConfirmSwap()

  return (
    <PlannedWriteDialog
      title="Is this your own swap?"
      description={`${amountText(outflow)} (${worthText(outflow, decimals)}) left ${placeText(outflow)} on ${timeText(outflow)}. Confirm only what you remember: it cannot be undone on this page.`}
      plan={arrivalId ? { ...plan, data: plan.data && { changed: !plan.data.unchanged } } : undefined}
      planText={
        <>
          {plan.data && planText(plan.data)}
          <Gaps label="What may make it wrong" items={plan.data?.warnings ?? []} />
        </>
      }
      unchangedText="This swap is confirmed already; there is nothing to write."
      // A write whose answer was lost has failed only until the new plan finds it done.
      write={{ isPending: confirm.isPending, error: plan.data?.unchanged && !plan.isFetching ? null : confirm.error }}
      verb={{ idle: 'Yes, my own swap', pending: 'Confirming…', failed: 'Cannot confirm' }}
      onCommit={() =>
        arrivalId &&
        confirm.mutate({ outflowEventId: outflow.eventId, arrivalEventId: arrivalId }, { onSuccess: onConfirmed })
      }
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <fieldset className="max-h-[40vh] space-y-1 overflow-y-auto text-sm" disabled={confirm.isPending}>
        <legend className="mb-1 font-medium">{arrivals.length > 1 ? 'Which of these did it come back as?' : 'It came back as'}</legend>
        {arrivals.map((a) => (
          <label key={a.arrival.eventId} className="flex items-start gap-2 py-1 [overflow-wrap:anywhere]">
            <input
              type="radio"
              name="arrival"
              className="mt-1"
              checked={arrivalId === a.arrival.eventId}
              onChange={() => {
                setArrivalId(a.arrival.eventId)
                confirm.reset()
              }}
            />
            <span className="min-w-0">
              <Arrival arrival={a} decimals={decimals} />
              {a.suggested && arrivals.length > 1 && <span className="text-muted-foreground"> · the likeliest</span>}
            </span>
          </label>
        ))}
      </fieldset>
    </PlannedWriteDialog>
  )
}
