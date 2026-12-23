'use client'

import Link from 'next/link'
import { WidgetCard } from '@/components/macro'
import { AlertsPanel, BondDates, Marks, PremiumFigure, RateFigure, ValueDate } from '@/components/yields/parts'
import { useYieldAlerts, useYieldRates, type YieldAlertsResult } from '@/hooks/use-yields'
import type { YieldRate } from '@/lib/api/backend-types'
import type { WidgetSize } from '@/lib/config/dashboard-widgets'
import {
  YIELD_KINDS,
  emptyKindReason,
  kindLabel,
  openAlerts,
  sectionTitle,
  sections,
  type YieldsData,
} from '@/lib/yields/view'
import type { WidgetProps } from '../widget-registry'

const ROWS_PER_KIND: Record<WidgetSize, number> = { s: 1, m: 1, l: 2 }
const MAX_ALERTS = 3

export function YieldsWidget({ instance, title }: WidgetProps) {
  return <YieldsCard title={title} data={useYieldRates()} alerts={useYieldAlerts()} rows={ROWS_PER_KIND[instance.size]} />
}

/** Open events, then the first rows of every kind in the page's own order: by size or by term, never by rate. */
export function YieldsCard({
  title,
  data,
  alerts,
  rows,
}: {
  title: string
  data: YieldsData
  alerts: YieldAlertsResult
  rows: number
}) {
  const empty = YIELD_KINDS.filter((k) => !data.rates.some((r) => r.kind === k))
  const open = openAlerts(alerts.data)

  return (
    <WidgetCard title={title} note="Observation, not advice">
      <div className="space-y-4">
        <AlertsPanel alerts={alerts} listed={open.slice(0, MAX_ALERTS)} />
        {open.length > MAX_ALERTS && (
          <p className="text-xs text-muted-foreground">{open.length - MAX_ALERTS} more on the yields page</p>
        )}
        {sections(data.rates, empty).map((s) => (
          <section key={s.currency} aria-label={sectionTitle(s.currency)}>
            <h3 className="border-b border-border pb-1 text-xs font-medium text-foreground">
              {sectionTitle(s.currency)}
            </h3>
            <ul className="divide-y divide-border">
              {s.blocks.map((b) => (
                <li key={b.kind} className="py-2">
                  <p className="text-xs text-muted-foreground">{kindLabel(b.kind)}</p>
                  {b.rates.length === 0 && (
                    <p className="text-xs text-muted-foreground">{emptyKindReason(b.kind, data)}</p>
                  )}
                  {b.rates.length > 0 && data.failed[b.kind] && (
                    <p role="alert" className="text-xs text-destructive">
                      Could not refresh: {data.failed[b.kind]}. These values were read earlier.
                    </p>
                  )}
                  {b.rates.slice(0, rows).map((r) => (
                    <Row key={`${r.source}:${r.id}`} rate={r} data={data} />
                  ))}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="text-xs text-muted-foreground">
          Largest pool and nearest term of each kind.{' '}
          <Link href="/yields" className="underline hover:text-foreground">
            All yields
          </Link>
        </p>
      </div>
    </WidgetCard>
  )
}

function Row({ rate, data }: { rate: YieldRate; data: YieldsData }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1 text-sm">
      <div className="min-w-0">
        <p className="font-medium text-foreground">
          {rate.name ?? rate.id} <Marks rate={rate} data={data} />
        </p>
        {rate.pool && (
          <p className="text-xs text-muted-foreground">
            {[rate.pool.protocol, rate.pool.chain].filter(Boolean).join(' · ')}
          </p>
        )}
        <BondDates rate={rate} sources={data.sources} />
        <ValueDate rate={rate} sources={data.sources} />
      </div>
      <div className="max-w-[55%] text-right">
        <RateFigure rate={rate} />
        <PremiumFigure rate={rate} data={data} />
      </div>
    </div>
  )
}
