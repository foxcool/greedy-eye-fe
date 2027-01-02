'use client'

import { useState } from 'react'
import { AssetLink } from '@/components/asset/asset-link'
import { WidgetCard } from '@/components/macro'
import { usePayouts } from '@/hooks/use-payouts'
import type { GetUpcomingPayoutsResponse, PayoutPaper, UpcomingPayout } from '@/lib/api/backend-types'
import { DEMO_MODE } from '@/lib/config/data-source'
import {
  amountText,
  codeBehindName,
  commonTax,
  countingNotes,
  dateWarning,
  emptyReason,
  isCancelled,
  isUnconfirmed,
  kindText,
  offerDays,
  paperGaps,
  paperLabel,
  payoutDays,
  payoutsProblem,
  recordText,
  taxText,
  totals,
} from '@/lib/payouts/view'
import { cn } from '@/lib/utils'
import type { WidgetProps } from '../widget-registry'

const ROWS_BY_SIZE = { s: 3, m: 5, l: 10 } as const

export function PayoutsWidget({ instance, title }: WidgetProps) {
  const days = payoutDays(instance.params.days)
  const { data, isPending, error } = usePayouts(days)
  return (
    <PayoutsCard
      title={title}
      days={days}
      data={data}
      loading={isPending}
      problem={error ? payoutsProblem(error, instance.params.portfolioId) : undefined}
      limit={ROWS_BY_SIZE[instance.size]}
    />
  )
}

/**
 * What held papers are to pay, by date. Nothing here has a colour of a gain: it is
 * a plan of the source, and a dividend not confirmed or cancelled says so in words.
 */
export function PayoutsCard({
  title,
  days,
  data,
  loading,
  problem,
  limit,
}: {
  title: string
  days: number
  data?: GetUpcomingPayoutsResponse
  loading?: boolean
  problem?: string
  limit: number
}) {
  return (
    <WidgetCard title={title} note={`${DEMO_MODE ? 'Demo data, ' : ''}next ${days} days`} loading={loading}>
      {problem || !data ? (
        <p role="alert" className="break-words text-sm text-destructive">
          {problem ?? 'Payouts unavailable: no answer from the backend'}
        </p>
      ) : (
        <PayoutsBody data={data} limit={limit} />
      )}
    </WidgetCard>
  )
}

type Papers = Map<string, PayoutPaper>

function PayoutsBody({ data, limit }: { data: GetUpcomingPayoutsResponse; limit: number }) {
  const [expanded, setExpanded] = useState(false)
  const empty = emptyReason(data)
  if (data.turnedOff) return <p className="text-sm text-muted-foreground">{empty}</p>

  const papers: Papers = new Map((data.papers ?? []).map((p) => [p.assetId, p]))
  const payouts = data.payouts ?? []
  const tax = commonTax(payouts)
  const gaps = paperGaps(data)
  const more = payouts.length > limit ? `Show all ${payouts.length}, with record dates` : 'Show record dates'
  return (
    <div className="space-y-1 text-sm">
      {empty ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <>
          <TotalsLine payouts={payouts} />
          <ul aria-label="Payouts by date" className="divide-y divide-border border-t border-border">
            {(expanded ? payouts : payouts.slice(0, limit)).map((p, i) => (
              <PayoutRow key={i} payout={p} paper={papers.get(p.assetId)} commonTax={tax} withDates={expanded} />
            ))}
          </ul>
        </>
      )}
      {/* Side by side while folded; an open one takes the whole width. Each is 24 px
          tall, so that a finger does not hit the next one. */}
      <div className="flex flex-wrap gap-x-4">
        {gaps && (
          <Fold summary={gaps.summary} className="basis-full" summaryClassName="text-ge-attention">
            <Lines items={gaps.lines} />
          </Fold>
        )}
        {!empty && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="py-1 text-xs underline underline-offset-2 hover:text-primary"
          >
            {expanded ? 'Show less' : more}
          </button>
        )}
        <Offers data={data} papers={papers} />
        {!empty && (
          <Fold summary="How this is counted">
            <Lines items={countingNotes(data)} />
          </Fold>
        )}
      </div>
    </div>
  )
}

function Fold({
  summary,
  className,
  summaryClassName,
  children,
}: {
  summary: string
  className?: string
  summaryClassName?: string
  children: React.ReactNode
}) {
  return (
    <details className={cn('min-w-0 text-xs text-muted-foreground open:basis-full', className)}>
      <summary className={cn('cursor-pointer break-words py-1', summaryClassName)}>
        <Wrapped text={summary} />
      </summary>
      <div className="space-y-0.5 pb-1">{children}</div>
    </details>
  )
}

function Lines({ items }: { items: string[] }) {
  return (
    <ul className="space-y-0.5">
      {items.map((line) => (
        <li key={line} className="break-words">
          <Wrapped text={line} />
        </li>
      ))}
    </ul>
  )
}

/** A date or a code with hyphens, or an amount with its currency, and the punctuation that holds to it. */
const UNBROKEN = /(\(?\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b[),.:;]*|<?[\d.,]*\d [A-Z]{3,}\b[),.:;]*)/

/** Text that wraps between its words, and inside a date, a code or an amount only when it is wider than the line. */
function Wrapped({ text }: { text: string }) {
  return text.split(UNBROKEN).map((part, i) =>
    // Every second part is what the pattern matched.
    i % 2 === 1 ? (
      // The line under a link does not reach into an inline block by itself.
      <span key={i} className="inline-block max-w-full break-words [text-decoration:inherit]">
        {part}
      </span>
    ) : (
      part
    )
  )
}

function PaperLink({ assetId, paper }: { assetId: string; paper?: PayoutPaper }) {
  return (
    <AssetLink assetId={assetId} className="underline decoration-muted-foreground underline-offset-4">
      <Wrapped text={paperLabel(paper)} />
    </AssetLink>
  )
}

function PayoutRow({
  payout,
  paper,
  commonTax,
  withDates,
}: {
  payout: UpcomingPayout
  paper?: PayoutPaper
  /** Said once beside the totals. */
  commonTax?: string
  withDates: boolean
}) {
  const { amount, known } = amountText(payout)
  const warning = dateWarning(payout)
  const dates = withDates && recordText(payout)
  return (
    <li className="py-1">
      {/* An amount with no room beside its paper goes whole to a line of its own. */}
      <div className="flex flex-wrap items-baseline gap-x-3">
        <p className="min-w-0 break-words font-medium text-foreground">
          <time dateTime={payout.date} className="mr-2 whitespace-nowrap font-normal tabular-nums text-muted-foreground">
            {payout.date}
          </time>
          <wbr />
          <PaperLink assetId={payout.assetId} paper={paper} />
        </p>
        <p className={cn('ml-auto min-w-0 break-words text-right', known ? 'tabular-nums text-foreground' : 'text-xs text-muted-foreground')}>
          {amount}
        </p>
      </div>
      <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
        <p className="min-w-0 break-words">
          {kindText(payout)}
          {isUnconfirmed(payout) && <Mark title="The source does not say it is declared: the amount and the dates may change.">not confirmed</Mark>}
          {isCancelled(payout) && <Mark title="The source says this dividend will not be paid.">cancelled</Mark>}
          {paper?.symbol && paper.name?.trim() && ` · ${codeBehindName(paper) ?? paper.name}`}
          {warning && <span className="text-foreground">{` · ${warning}`}</span>}
        </p>
        {known && taxText(payout) !== commonTax && <p className="shrink-0 text-right">{taxText(payout)}</p>}
      </div>
      {dates && (
        <p className="break-words text-xs text-muted-foreground">
          <Wrapped text={dates} />
        </p>
      )}
    </li>
  )
}

/** In words and a border, without a colour: amber is for what the widget cannot see. */
function Mark({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <span title={title} className="ml-1 whitespace-nowrap rounded border border-muted-foreground px-1 text-foreground">
      {children}
    </span>
  )
}

function TotalsLine({ payouts }: { payouts: UpcomingPayout[] }) {
  const { amounts, notes } = totals(payouts)
  return (
    <div>
      {amounts.length > 0 ? (
        <ul aria-label="Totals by currency" className="flex flex-wrap gap-x-4 text-xl font-bold tabular-nums text-foreground">
          {amounts.map((amount) => (
            <li key={amount} className="min-w-0 break-words">
              {amount}
            </li>
          ))}
        </ul>
      ) : (
        <p className="font-medium text-foreground">No amount is known</p>
      )}
      <p className="break-words text-xs text-muted-foreground">
        <Wrapped text={notes.join(' · ')} />
      </p>
    </div>
  )
}

/** Days a bond may end early, folded apart from the money. */
function Offers({ data, papers }: { data: GetUpcomingPayoutsResponse; papers: Papers }) {
  const days = offerDays(data.offers ?? [])
  if (days.length === 0) return null
  return (
    <Fold summary={`Bond offers, not payouts: ${days.length}, first on ${days[0].date}`}>
      <p>A bond may end early on such a day. No money is paid by the offer alone.</p>
      <ul className="space-y-0.5">
        {days.map(({ assetId, date, codes }) => {
          const paper = papers.get(assetId)
          const code = codeBehindName(paper)
          return (
            <li key={`${date} ${assetId}`} className="break-words">
              <span className="whitespace-nowrap tabular-nums">{date}</span> <PaperLink assetId={assetId} paper={paper} />
              {code && ` (${code})`}
              {codes.length > 0 && ` · type ${codes.join(' and ')} at the source`}
            </li>
          )
        })}
      </ul>
    </Fold>
  )
}
