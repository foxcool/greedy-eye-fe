'use client'

import { useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAssetsByIds } from '@/hooks/use-assets'
import { useBalanceHeatmap } from '@/hooks/use-heatmap'
import { useYieldAlerts, useYieldRates, type YieldAlertsResult } from '@/hooks/use-yields'
import type { YieldKind, YieldRate } from '@/lib/api/backend-types'
import { DEMO_MODE } from '@/lib/config/data-source'
import {
  YIELD_KINDS,
  emptyKindReason,
  endedAlerts,
  isPoolKind,
  isStillRead,
  kindLabel,
  openAlerts,
  partNote,
  poolCheckLines,
  sectionTitle,
  sections,
  silentSource,
  sourceLabel,
  sourceProblem,
  usd,
  type YieldBlock,
  type YieldsData,
} from '@/lib/yields/view'
import { MyAssets } from './my-assets'
import { AlertLine, AlertsPanel, AskAgain, BondDates, Marks, PremiumFigure, RateFigure, ValueDate } from './parts'

const ANY = 'any'
const SIZES = ['10000000', '100000000', '500000000', '1000000000']

/** Two questions: what is paid for the coins I hold, and what is paid at all. */
export function YieldsPage() {
  const [minSize, setMinSize] = useState('')
  const alerts = useYieldAlerts()
  // The size filter belongs to the market list; the same answer serves both until it is used.
  const all = useYieldRates()
  const market = useYieldRates(minSize)
  const map = useBalanceHeatmap()
  // The map does not say what is a coin and what a share or a currency.
  const drawn = map.data?.nodes?.flatMap((n) => n.assetId ?? [])
  const catalogue = useAssetsByIds(DEMO_MODE || !all.assetMatches ? undefined : drawn)
  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-bold text-foreground">Yields</h1>
        {DEMO_MODE && <span className="text-xs text-muted-foreground">Demo · invented data</span>}
      </div>
      <Tabs defaultValue="mine">
        <TabsList>
          <TabsTrigger value="mine">For my assets</TabsTrigger>
          <TabsTrigger value="market">Market</TabsTrigger>
        </TabsList>
        <TabsContent value="mine" className="mt-4 space-y-4">
          <MyAssets data={all} map={map} catalogue={catalogue} />
        </TabsContent>
        <TabsContent value="market" className="mt-4">
          <YieldsView data={market} alerts={alerts} minSize={minSize} onMinSizeChange={setMinSize} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

export interface YieldsViewProps {
  data: YieldsData
  alerts: YieldAlertsResult
  /** Dollars; empty is the instance's own setting. The server applies it. */
  minSize: string
  onMinSizeChange: (value: string) => void
}

export function YieldsView({ data, alerts, minSize, onMinSizeChange }: YieldsViewProps) {
  const [kind, setKind] = useState(ANY)
  const [chain, setChain] = useState(ANY)
  const [protocol, setProtocol] = useState(ANY)

  // Only pools have a chain or a protocol, so a filter on either leaves the
  // rest out, as the backend's own filter does.
  const poolsOnly = chain !== ANY || protocol !== ANY
  const wanted = (k: YieldKind) => (kind === ANY || k === kind) && (!poolsOnly || isPoolKind(k))
  const shown = data.rates.filter(
    (r) =>
      wanted(r.kind ?? 'YIELD_KIND_UNSPECIFIED') &&
      (chain === ANY || r.pool?.chain === chain) &&
      (protocol === ANY || r.pool?.protocol === protocol)
  )
  // Kinds with nothing to filter say why; ones the filters emptied just go.
  const empty = YIELD_KINDS.filter((k) => wanted(k) && !data.rates.some((r) => r.kind === k))
  const listed = sections(shown, empty)

  const known = new Set(data.rates.filter((r) => r.pool).map((r) => r.id))
  const elsewhere = openAlerts(alerts.data).filter((a) => !known.has(a.poolId ?? ''))

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        What instruments pay per year now. An observation, not advice: a high rate is a sign of risk. Pools are listed
        largest first, the rest by the day their yield runs to. Currencies are not compared with each other.
      </p>

      <div className="flex flex-wrap gap-2">
        <Filter label="Kind" value={kind} onChange={setKind} any="Any kind"
          options={YIELD_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))} />
        <Filter label="Chain" value={chain} onChange={setChain} any="Any chain"
          options={named(data.rates.map((r) => r.pool?.chain), chain)} />
        <Filter label="Protocol" value={protocol} onChange={setProtocol} any="Any protocol"
          options={named(data.rates.map((r) => r.pool?.protocol), protocol)} />
        <Filter label="Pool size" value={minSize || ANY} onChange={(v) => onMinSizeChange(v === ANY ? '' : v)}
          any={!minSize && data.minSizeUsd ? `Pools from ${usd(data.minSizeUsd)} (default)` : 'Default pool size'}
          options={SIZES.map((s) => ({ value: s, label: `Pools from ${usd(s)}` }))} />
      </div>

      <SourceNotes data={data} />
      <AlertsPanel alerts={alerts} listed={elsewhere} ended={endedAlerts(alerts.data)} />

      {listed.length === 0 && <p className="text-sm text-muted-foreground">Nothing matches these filters.</p>}
      {listed.map((s) => (
        <section key={s.currency} aria-label={sectionTitle(s.currency)} className="space-y-4">
          <h2 className="border-b border-border pb-1 text-lg font-medium text-foreground">{sectionTitle(s.currency)}</h2>
          {s.blocks.map((b) => (
            <Block key={b.kind} block={b} data={data} alerts={alerts} />
          ))}
        </section>
      ))}
    </div>
  )
}

function named(values: (string | undefined)[], selected: string) {
  // A chosen value stays offered while the answer it came from is replaced.
  const all = new Set(values.filter((v): v is string => Boolean(v)))
  if (selected !== ANY) all.add(selected)
  return [...all].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }))
}

function Filter({
  label,
  value,
  onChange,
  any,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  any: string
  options: { value: string; label: string }[]
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-[14rem]" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{any}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Sources that did not answer, or not in full. The rest of the page does not depend on them. */
function SourceNotes({ data }: { data: YieldsData }) {
  const notes = data.sources.flatMap((s) => {
    const part = partNote(s) ?? []
    if (!s.available) return isStillRead(s) ? part : [`Unavailable. ${sourceProblem(s)}`]
    return [s.refreshFailed ? silentSource(s) : [], part].flat()
  })
  if (notes.length === 0) return null
  return (
    <div className="space-y-1 rounded-md border border-border px-3 py-2">
      <ul aria-label="Sources that did not answer in full" className="space-y-1">
        {notes.map((n) => (
          <li key={n} className="text-xs text-ge-attention">
            {n}
          </li>
        ))}
      </ul>
      <AskAgain data={data} />
    </div>
  )
}

function Block({ block, data, alerts }: { block: YieldBlock; data: YieldsData; alerts: YieldAlertsResult }) {
  const { kind, rates } = block
  const failed = data.failed[kind]
  const pools = isPoolKind(kind)
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-foreground">{kindLabel(kind)}</h3>
      {rates.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyKindReason(kind, data)}</p>
      ) : (
        <>
          {failed && (
            <p role="alert" className="text-xs text-destructive">
              Could not refresh: {failed}. These values were read earlier.
            </p>
          )}
          <div className="rounded-lg border border-border">
            <Table aria-label={kindLabel(kind)} className="max-md:block md:min-w-[48rem] md:table-fixed">
              {/* On a phone a row is a card: a sideways scroll would hide the premium and the events. */}
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead className="w-[26%]">{pools ? 'Pool' : 'Instrument'}</TableHead>
                  <TableHead className="w-[20%]">Rate per year</TableHead>
                  <TableHead className="w-[22%]">Premium over risk-free</TableHead>
                  <TableHead className="w-[32%]">{pools ? 'Size and events' : 'Runs to'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {rates.map((r) => (
                  <Row key={`${r.source}:${r.id}`} rate={r} data={data} alerts={alerts} />
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  )
}

function Row({ rate, data, alerts }: { rate: YieldRate; data: YieldsData; alerts: YieldAlertsResult }) {
  const { pool } = rate
  const about = pool ? [pool.protocol, pool.chain, pool.note] : [sourceLabel(rate.source ?? ''), rate.bond?.isin]
  return (
    <TableRow className="align-top max-md:block max-md:py-1 [&>td]:align-top max-md:[&>td]:block max-md:[&>td]:whitespace-normal max-md:[&>td]:py-1">
      <TableCell>
        <p className="font-medium text-foreground">{rate.name ?? rate.id}</p>
        <p className="text-xs text-muted-foreground">{about.filter(Boolean).join(' · ')}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          <Marks rate={rate} data={data} />
        </div>
      </TableCell>
      <TableCell>
        <RateFigure rate={rate} />
        <ValueDate rate={rate} sources={data.sources} />
      </TableCell>
      <TableCell>
        <PremiumFigure rate={rate} data={data} />
      </TableCell>
      <TableCell className="space-y-1">
        {pool ? (
          <>
            <p className="tabular-nums text-foreground">
              {pool.sizeUsd ? <><span className="md:hidden">Size </span>{usd(pool.sizeUsd)}</> : 'size not stated'}
            </p>
            <PoolEvents poolId={rate.id} alerts={alerts} />
          </>
        ) : (
          <BondDates rate={rate} sources={data.sources} />
        )}
      </TableCell>
    </TableRow>
  )
}

function PoolEvents({ poolId, alerts }: { poolId: string; alerts: YieldAlertsResult }) {
  const { data } = alerts
  if (!data) return <p className="text-xs text-muted-foreground">events {alerts.error ? 'unavailable' : 'loading'}</p>
  return (
    <>
      {openAlerts(data)
        .filter((a) => a.poolId === poolId)
        .map((a) => (
          <AlertLine key={a.id} alert={a} checkedOn={data.checkedOn} />
        ))}
      {poolCheckLines(poolId, data).map((line) => (
        <p key={line} className="text-xs text-muted-foreground">
          {line}
        </p>
      ))}
    </>
  )
}
