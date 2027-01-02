import { useLayoutEffect, useRef } from 'react'
import { Badge } from './badge'
import type { GetYieldAlertsResponse, YieldAlert, YieldRate, YieldSource } from '@/lib/api/backend-types'
import {
  alertSummary,
  alertText,
  bondDates,
  endReason,
  marks,
  percent,
  premiumText,
  premiumUnchecked,
  staleMark,
  valueDate,
  type YieldsData,
} from '@/lib/yields/view'
import type { YieldAlertsResult } from '@/hooks/use-yields'

// Shared by the page and the widget. A rate is always plain text: red and green
// are for market moves, and a high rate is not a gain.

export function Marks({ rate, data }: { rate: YieldRate; data: YieldsData }) {
  return marks(rate, data.groups).map((m) => (
    <Badge key={m.label} title={m.title}>
      {m.label}
    </Badge>
  ))
}

/** The rate, and for a pool what it is made of. */
export function RateFigure({ rate }: { rate: YieldRate }) {
  const { pool } = rate
  return (
    <>
      <p className="font-semibold tabular-nums text-foreground">
        {rate.rate === undefined ? 'not stated' : percent(rate.rate)}
      </p>
      {pool && (
        <p className="text-xs text-muted-foreground">
          base {pool.baseRate === undefined ? 'not stated' : percent(pool.baseRate)}, reward{' '}
          {pool.rewardRate === undefined ? 'not stated' : percent(pool.rewardRate)}
        </p>
      )}
    </>
  )
}

export function BondDates({ rate, sources }: { rate: YieldRate; sources: YieldSource[] }) {
  return bondDates(rate, sources).map((line) => (
    <p key={line} className="text-xs text-muted-foreground">
      {line}
    </p>
  ))
}

export function PremiumFigure({ rate, data }: { rate: YieldRate; data: YieldsData }) {
  const { points, detail } = premiumText(rate, data)
  return (
    <>
      <p className={points ? 'tabular-nums text-foreground' : 'text-xs text-muted-foreground'}>
        {points ?? `No premium: ${detail}`}
      </p>
      {points && <p className="text-xs text-muted-foreground">{detail}</p>}
      {premiumUnchecked(rate) && <p className="text-xs text-muted-foreground">not checked for a high premium</p>}
    </>
  )
}

export function ValueDate({ rate, sources }: { rate: YieldRate; sources: YieldSource[] }) {
  const stale = staleMark(rate, sources)
  return (
    <p className="text-xs text-muted-foreground">
      {valueDate(rate)} {stale && <Badge title={stale.title}>{stale.label}</Badge>}
    </p>
  )
}

export function AlertLine({
  alert,
  checkedOn,
  named,
}: {
  alert: YieldAlert
  checkedOn?: string
  /** Name the pool, where the line does not stand beside it. */
  named?: boolean
}) {
  const { title, detail } = alertText(alert, checkedOn)
  return (
    <div className="text-xs">
      <p className={alert.endedOn ? 'font-medium text-muted-foreground' : 'font-medium text-ge-attention'}>
        {named && `${[alert.name, alert.protocol, alert.chain, alert.note].filter(Boolean).join(' · ')}: `}
        {title}
      </p>
      <p className="text-muted-foreground">{detail}</p>
      {alert.endedOn && <p className="text-muted-foreground">{endReason(alert)}</p>}
    </div>
  )
}

/** The state of the alerts as a whole, the given open ones by name, and those that are over folded away. */
export function AlertsPanel({
  alerts,
  listed,
  ended = [],
}: {
  alerts: YieldAlertsResult
  listed: YieldAlert[]
  ended?: YieldAlert[]
}) {
  const { data, loading, error } = alerts
  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-xs text-destructive">
          Events unavailable: {error}
        </p>
      )}
      {loading && <p className="text-xs text-muted-foreground">Loading events…</p>}
      {data && <SummaryLine data={data} />}
      {listed.map((a) => (
        <AlertLine key={a.id} alert={a} checkedOn={data?.checkedOn} named />
      ))}
      {ended.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
            Ended, raised in the last 30 days: {ended.length}
          </summary>
          <div className="mt-2 space-y-2">
            {ended.map((a) => (
              <AlertLine key={a.id} alert={a} named />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

/** For sources the page has stopped asking for; nothing when there are none. */
export function AskAgain({ data }: { data: YieldsData }) {
  return data.askAgain ? <AskButton ask={data.askAgain} asking={data.asking} /> : null
}

function AskButton({ ask, asking }: { ask: () => void; asking?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null)
  // It goes once there is an answer. The focus must not go with it.
  useLayoutEffect(() => {
    const button = ref.current
    return () => {
      if (button && button === document.activeElement) {
        button.closest<HTMLElement>('[role=tabpanel]')?.focus({ preventScroll: true })
      }
    }
  }, [])
  return (
    <button
      ref={ref}
      type="button"
      // Not disabled: that would drop the focus too.
      aria-disabled={asking}
      onClick={asking ? undefined : ask}
      className="py-1 text-xs text-foreground underline underline-offset-2 hover:text-primary aria-disabled:cursor-default aria-disabled:opacity-60"
    >
      Ask again
    </button>
  )
}

/** What is shown from an earlier reading, and why. */
export function StaleNotes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null
  return (
    <ul aria-label="Not current" className="space-y-1">
      {notes.map((n) => (
        <li key={n} className="break-words text-xs text-ge-attention">
          {n}
        </li>
      ))}
    </ul>
  )
}

function SummaryLine({ data }: { data: GetYieldAlertsResponse }) {
  return <p className="text-xs text-muted-foreground">Pool events: {alertSummary(data)}</p>
}
