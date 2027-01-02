import { useEffect, useRef, useState } from 'react'
import { PlannedWriteDialog } from '@/components/planned-write-dialog'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  useConfirmSwap,
  useExpenseCategories,
  usePlanSpending,
  usePlanSwap,
  useRecordSpending,
} from '@/hooks/use-cashflow'
import type { ListSwapCandidatesResponse, SwapArrival, SwapCandidate, SwapSide } from '@/lib/api/backend-types'
import {
  SWAPS_ID,
  amountText,
  categoryOptions,
  delayText,
  placeText,
  planText,
  spanText,
  spendingPlanText,
  timeText,
  worthText,
} from '@/lib/cashflow/swaps'
import { Gaps } from './parts'

/** What the reader says of an outflow: it came back, or it was spending. */
type Answer = 'swap' | 'spending'

/**
 * Outflows that may have come back to the reader on another chain. Nothing is
 * shown when there is none and no sum beside speaks of any.
 */
export function SwapsSection({ span, data, rereading, onReread, counted, othersCounted, error }: {
  /** The days looked at. */
  span: { from: string; to: string }
  data?: ListSwapCandidatesResponse
  rereading: boolean
  onReread: () => void
  /** Whether a sum on the page names possible swaps. */
  counted: boolean
  /** Whether portfolios of somebody else are in those sums. */
  othersCounted: boolean
  error?: string
}) {
  const [checked, setChecked] = useState<{ candidate: SwapCandidate; answer: Answer }>()
  const [done, setDone] = useState('')
  // Whose dialog was closed with no answer seen. A write may have gone through all
  // the same: its answer was lost, or the dialog was closed before it came.
  const [left, setLeft] = useState<SwapSide>()
  const heading = useRef<HTMLHeadingElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const candidates = data?.candidates ?? []
  const warnings = data?.warnings ?? []
  // As last read: a refused write reads the list again under the dialog.
  const listed = candidates.find((c) => c.outflow.eventId === checked?.candidate.outflow.eventId)
  const gone = left !== undefined && data !== undefined && !error && !candidates.some((c) => c.outflow.eventId === left.eventId)
  useEffect(() => {
    // The button that had the focus went with its row.
    if (gone && document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
  }, [gone])
  const Dialog = checked?.answer === 'spending' ? SpendingDialog : ConfirmSwapDialog
  // Kept while a dialog is open, as a reread may take its row off the list, and
  // after it, to say what was done.
  if (!checked && !done && !left && !error && candidates.length === 0 && !counted) return null

  return (
    <section id={SWAPS_ID} aria-label="Possible swaps" className="scroll-mt-32 md:scroll-mt-20 space-y-3">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-medium text-foreground outline-none">Possible swaps</h2>
        <p className="text-xs text-muted-foreground">
          Money that left one chain, while something of about the same worth reached another account or chain of yours
          within minutes. Spending that counts the account keeps it until you confirm. All your accounts, {spanText(span)}.
        </p>
        <p role="status" className="text-sm text-foreground [overflow-wrap:anywhere]">{done || (gone && `${amountText(left)} is no longer among the possible swaps.`)}</p>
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
              onAnswer={(answer, button) => {
                returnTo.current = button
                setDone('')
                setLeft(undefined)
                setChecked({ candidate: c, answer })
                if (answer === 'spending') onReread()
              }}
            />
          ))}
        </ul>
      )}
      <Gaps label="What may make the list wrong" items={warnings} />
      {checked && (
        <Dialog
          candidate={listed ?? checked.candidate}
          decimals={data?.valueDecimals}
          span={span}
          list={{ has: Boolean(listed), isFetching: rereading, error }}
          onAnswered={(said) => {
            // Its row is about to go, and the focus would go with it.
            returnTo.current = heading.current
            setDone(said)
            setChecked(undefined)
          }}
          onClose={() => {
            setLeft(checked.candidate.outflow)
            setChecked(undefined)
          }}
          onCloseAutoFocus={() => (returnTo.current?.isConnected ? returnTo.current : heading.current)?.focus()}
        />
      )}
    </section>
  )
}

function Candidate({ candidate, decimals, onAnswer }: { candidate: SwapCandidate; decimals?: number; onAnswer: (answer: Answer, button: HTMLElement) => void }) {
  const { outflow, arrivals = [], arrivalLost } = candidate
  const likeliest = arrivals.find((a) => a.suggested)
  const others = arrivals.length - (likeliest ? 1 : 0)
  const which = `${amountText(outflow)}, ${timeText(outflow)}`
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
      <div className="flex gap-2">
        {arrivals.length > 0 && (
          <Button type="button" variant="outline" size="sm" aria-label={`Check ${which}`} onClick={(e) => onAnswer('swap', e.currentTarget)}>
            Check
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" aria-label={`It was spending: ${which}`} onClick={(e) => onAnswer('spending', e.currentTarget)}>
          It was spending
        </Button>
      </div>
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

const leftText = (outflow: SwapSide, decimals?: number) =>
  `${amountText(outflow)} (${worthText(outflow, decimals)}) left ${placeText(outflow)} on ${timeText(outflow)}.`

interface AnswerDialogProps {
  candidate: SwapCandidate
  decimals?: number
  /** The days of the list. */
  span: { from: string; to: string }
  /** Whether the list, as last read, has the candidate still. */
  list: { has: boolean; isFetching: boolean; error?: string }
  /** Takes what was recorded, in words. */
  onAnswered: (said: string) => void
  onClose: () => void
  onCloseAutoFocus: () => void
}

/** Opens with the likeliest arrival planned; only the button beside the plan writes. */
function ConfirmSwapDialog({ candidate, decimals, onAnswered, onClose, onCloseAutoFocus }: AnswerDialogProps) {
  const { outflow, arrivals = [] } = candidate
  const [arrivalId, setArrivalId] = useState(
    () => (arrivals.find((a) => a.suggested) ?? (arrivals.length === 1 ? arrivals[0] : undefined))?.arrival.eventId
  )
  const plan = usePlanSwap(outflow.eventId, arrivalId)
  const confirm = useConfirmSwap()

  return (
    <PlannedWriteDialog
      title="Is this your own swap?"
      description={`${leftText(outflow, decimals)} Confirm only what you remember: it cannot be undone on this page.`}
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
        confirm.mutate(
          { outflowEventId: outflow.eventId, arrivalEventId: arrivalId },
          { onSuccess: () => onAnswered(`Confirmed: ${amountText(outflow)} is recorded as your own transfer.`) }
        )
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

/**
 * Records an outflow as spending under a category. The plan does not tell when the
 * outflow was answered meanwhile, so the button waits for the list to be read again
 * and to have the outflow still; the write itself checks once more.
 */
function SpendingDialog({ candidate, decimals, span, list, onAnswered, onClose, onCloseAutoFocus }: AnswerDialogProps) {
  const { outflow } = candidate
  const [categoryId, setCategoryId] = useState<string>()
  const categories = useExpenseCategories()
  const plan = usePlanSpending(outflow.eventId, categoryId)
  const record = useRecordSpending(span)
  const options = categoryOptions(categories.data ?? [])
  const nameOf = (id?: string) => options.find((o) => o.id === id)?.label ?? 'a category that is not in the list'
  const isFetching = plan.isFetching || list.isFetching
  const unchanged = Boolean(plan.data?.unchanged)

  return (
    <PlannedWriteDialog
      title="Was this spending?"
      description={`${leftText(outflow, decimals)} Once recorded it leaves this list, and that cannot be undone on this page.`}
      plan={
        categoryId
          ? {
              data: plan.data && { changed: !unchanged && list.has },
              error: plan.error ?? (list.error && !unchanged ? new Error(list.error) : null),
              isFetching,
            }
          : undefined
      }
      planText={
        <>
          {plan.data && spendingPlanText(plan.data, candidate, decimals, nameOf(plan.data.categoryId))}
          <Gaps label="What may make it wrong" items={plan.data?.warnings ?? []} />
        </>
      }
      unchangedText={
        unchanged
          ? 'It is recorded so already; there is nothing to write.'
          : 'It is no longer among the possible swaps: it was answered meanwhile. There is nothing to write.'
      }
      // A write whose answer was lost has failed only until the new plan finds it done.
      write={{ isPending: record.isPending, error: unchanged && !isFetching ? null : record.error }}
      verb={{ idle: 'Yes, it was spending', pending: 'Recording…', failed: 'Cannot record' }}
      onCommit={() =>
        categoryId &&
        record.mutate(
          { eventId: outflow.eventId, categoryId },
          {
            onSuccess: (written) =>
              onAnswered(
                `Recorded: ${amountText(outflow)} is ${
                  written.kind === 'EXPENSE_KIND_OWN_TRANSFER' ? 'your own transfer' : `spending under ${nameOf(written.categoryId)}`
                }.`
              ),
          }
        )
      }
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {!categories.data ? (
        categories.error ? (
          <p role="alert" className="text-sm text-destructive">Categories unavailable: {categories.error.message}</p>
        ) : (
          <p className="text-sm text-muted-foreground">Loading the categories…</p>
        )
      ) : options.length === 0 ? (
        <p className="text-sm text-muted-foreground">There is no category to record it under.</p>
      ) : (
        <Select
          value={categoryId ?? ''}
          disabled={record.isPending}
          onValueChange={(id) => {
            setCategoryId(id)
            record.reset()
          }}
        >
          {/* A long name is cut here and wraps in the list; neither leaves a phone. */}
          <SelectTrigger aria-label="Category" className="min-w-0">
            <SelectValue placeholder="Choose a category" />
          </SelectTrigger>
          <SelectContent className="max-w-[var(--radix-select-trigger-width)] [overflow-wrap:anywhere]">
            {options.map((o) => (
              <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </PlannedWriteDialog>
  )
}
