'use client'

import Link from 'next/link'
import { WidgetCard } from '@/components/macro'
import { Badge } from '@/components/yields/badge'
import { StaleNotes } from '@/components/yields/parts'
import { useBalanceHeatmap, type HeatmapResult } from '@/hooks/use-heatmap'
import { useYieldAlerts, useYieldRates, type YieldAlertsResult } from '@/hooks/use-yields'
import { formatCurrency } from '@/lib/mocks/portfolio-utils'
import { cannotMatch, missingPools, myYields, nowText, rateSpread, riskFreeRate, staleNotes, touchedAssets } from '@/lib/yields/mine'
import { openAlerts, percent, type YieldsData } from '@/lib/yields/view'
import type { WidgetProps } from '../widget-registry'

const ASSETS = 3
const NAMED_ALERTS = 2

export function YieldsWidget({ title }: WidgetProps) {
  return <YieldsCard title={title} data={useYieldRates()} alerts={useYieldAlerts()} map={useBalanceHeatmap()} />
}

/** The risk-free rate, the largest own coins with the spread of their pools' rates, and the open events. */
export function YieldsCard({
  title,
  data,
  alerts,
  map,
}: {
  title: string
  data: YieldsData
  alerts: YieldAlertsResult
  map: HeatmapResult
}) {
  const riskFree = riskFreeRate(data)
  // In one line: the page says why.
  const stale = [...new Set(staleNotes(data, map).map((n) => n.what))]
  const notes = stale.length > 0 ? [`Read earlier, could not be refreshed: ${stale.join(', ')}.`] : []
  return (
    <WidgetCard title={title} note={`risk-free ${riskFree === undefined ? 'not known' : percent(riskFree)}`}>
      <div className="space-y-2 text-sm">
        <Coins data={data} map={map} />
        <Events data={data} alerts={alerts} map={map} />
        <StaleNotes notes={[...notes, ...missingPools(data)]} />
        <p className="text-xs text-muted-foreground">
          Observation, not advice.{' '}
          <Link href="/yields" className="underline hover:text-foreground">
            All yields
          </Link>
        </p>
      </div>
    </WidgetCard>
  )
}

function Coins({ data, map }: { data: YieldsData; map: HeatmapResult }) {
  const problem = cannotMatch(data)
  if (problem) return <p className="text-xs text-muted-foreground">{problem}</p>
  if (!map.data) {
    return map.error ? (
      <p role="alert" className="text-xs text-destructive">Your assets are unavailable: {map.error.message}</p>
    ) : (
      <p className="text-xs text-muted-foreground">Loading your assets…</p>
    )
  }
  const withPools = myYields(map.data, data).assets.filter((a) => a.pools.length > 0)
  if (withPools.length === 0) {
    return <p className="text-xs text-muted-foreground">No pool matched to your assets.</p>
  }
  return (
    <ul className="divide-y divide-border">
      {withPools.slice(0, ASSETS).map((a) => (
        <li key={a.assetId} className="flex items-baseline justify-between gap-3 py-1.5">
          <span className="min-w-0 break-words text-foreground">
            {a.label}{' '}
            <span className="text-muted-foreground">
              {a.now.length > 1 ? nowText(a.now) : `${formatCurrency(a.value)} ${nowText(a.now)}`}
            </span>{' '}
            {a.pools.some((r) => r.pool?.unusuallyHigh) && (
              <Badge title="The rate of a pool here is far above its group: a sign of risk.">unusually high</Badge>
            )}
          </span>
          <span className="shrink-0 tabular-nums text-foreground">{rateSpread(a.pools)}</span>
        </li>
      ))}
    </ul>
  )
}

function Events({ data, alerts, map }: { data: YieldsData; alerts: YieldAlertsResult; map: HeatmapResult }) {
  if (alerts.error) return <p className="text-xs text-destructive">Pool events unavailable: {alerts.error}</p>
  if (!alerts.data) return <p className="text-xs text-muted-foreground">Loading pool events…</p>
  if (!alerts.data.checkedOn) return <p className="text-xs text-muted-foreground">Pool events: not checked yet</p>

  const checked = alerts.data.stale ? `, last checked on ${alerts.data.checkedOn}` : ''
  const open = openAlerts(alerts.data)
  if (open.length === 0) return <p className="text-xs text-muted-foreground">No open pool events{checked}</p>

  const names = [...new Set(open.map((a) => a.name ?? a.poolId ?? 'unnamed pool'))]
  const more = names.length > NAMED_ALERTS ? ` and ${names.length - NAMED_ALERTS} more` : ''
  const touched = map.data && data.assetMatches ? touchedAssets(open, map.data, data) : undefined
  return (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium text-ge-attention">
        {open.length} open pool {open.length === 1 ? 'event' : 'events'}
      </span>
      {`: ${names.slice(0, NAMED_ALERTS).join(', ')}${more}${checked}. `}
      {touched && (touched.length > 0 ? `About your ${touched.join(', ')}.` : 'None found to be about your coins.')}
    </p>
  )
}
