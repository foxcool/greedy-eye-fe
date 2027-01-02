import { AssetLink } from '@/components/asset/asset-link'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { HeatmapResult } from '@/hooks/use-heatmap'
import type { Asset, YieldRate } from '@/lib/api/backend-types'
import { formatCurrency } from '@/lib/mocks/portfolio-utils'
import { cannotMatch, missingPools, myYields, riskFreeRate, staleNotes, type MyAsset } from '@/lib/yields/mine'
import { emptyKindReason, percent, usd, type YieldsData } from '@/lib/yields/view'
import { AskAgain, Marks, StaleNotes } from './parts'

const NAMED = 8
const COIN = 'ASSET_TYPE_CRYPTOCURRENCY'

export interface MyAssetsProps {
  data: YieldsData
  map: HeatmapResult
  /** The catalogue rows of the map, to tell a coin from a share or a currency. */
  catalogue?: { data?: Asset[]; isLoading: boolean }
}

/** Each coin in the reader's total, whether it earns now, and what the largest pools for it pay. */
export function MyAssets({ data, map, catalogue }: MyAssetsProps) {
  const riskFree = riskFreeRate(data)
  const rateGivenUp = riskFree === undefined && data.sources.some((s) => s.source === 'fred' && s.givenUp)
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Risk-free, US Treasury 3 months:{' '}
        <span className="tabular-nums text-foreground">
          {riskFree === undefined ? lower(emptyKindReason('YIELD_KIND_US_TREASURY', data)) : percent(riskFree)}
        </span>
        . Assets by amount, pools largest first. An observation, not advice.
      </p>
      {rateGivenUp && <AskAgain data={data} />}
      <StaleNotes notes={[...staleNotes(data, map).map((n) => n.why), ...missingPools(data)]} />
      <Body data={data} map={map} catalogue={catalogue} />
    </div>
  )
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

function Body({ data, map, catalogue }: MyAssetsProps) {
  const problem = cannotMatch(data)
  if (problem) return <p role="status" className="text-sm text-muted-foreground">{problem}</p>
  if (!map.data) {
    return map.error ? (
      <p role="alert" className="text-sm text-destructive">Your assets are unavailable: {map.error.message}</p>
    ) : (
      <p className="text-sm text-muted-foreground">Loading your assets…</p>
    )
  }

  const { assets, without } = myYields(map.data, data)
  const unpriced = map.data.coverage?.unpricedCount ?? 0
  const types = new Map(catalogue?.data?.map((a) => [a.id, a.type]))
  const coins = without.filter((a) => (types.get(a.assetId) ?? COIN) === COIN)
  const pools = data.rates.filter((r) => r.pool)
  const untied = pools.filter((r) => !r.pool?.assetId).length
  return (
    <>
      {assets.length > 0 && (
        <div className="rounded-lg border border-border">
          <Table aria-label="Yields for my assets" className="max-md:block md:table-fixed">
            {/* On a phone a row is a card, as in the market list. */}
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead className="w-[14%]">Asset</TableHead>
                <TableHead className="w-[14%] text-right">You hold</TableHead>
                <TableHead className="w-[24%] pl-6">Now</TableHead>
                <TableHead>
                  <span className="flex justify-between gap-3">
                    <span>Largest pools for the same coin</span>
                    <span className="text-right">Rate per year</span>
                  </span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {assets.map((a) => (
                <Row key={a.assetId} asset={a} data={data} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {assets.length === 0 && without.length === 0 && (
        <p className="text-sm text-muted-foreground">No asset in your total has a price yet.</p>
      )}
      {/* A pool nobody could tie to a coin may well take one of these, so none is said to have no pool. */}
      {coins.length > 0 && !catalogue?.isLoading && (
        <p className="text-xs text-muted-foreground">
          No pool matched to: {coins.slice(0, NAMED).map((a) => a.label).join(', ')}
          {coins.length > NAMED && ` and ${coins.length - NAMED} more`}. There may be none
          {data.minSizeUsd && ` of ${usd(data.minSizeUsd)} or more`}, or it could not be tied to the coin
          {untied > 0 && `: ${untied} of the ${pools.length} listed pools ${untied === 1 ? 'is' : 'are'} tied to no asset`}.
        </p>
      )}
      {unpriced > 0 && (
        <p className="text-xs text-muted-foreground">
          {unpriced} {unpriced === 1 ? 'position has' : 'positions have'} no price and {unpriced === 1 ? 'is' : 'are'} not
          shown here.
        </p>
      )}
    </>
  )
}

function Row({ asset, data }: { asset: MyAsset; data: YieldsData }) {
  return (
    <TableRow className="max-md:block max-md:py-2 [&>td]:align-top max-md:[&>td]:block max-md:[&>td]:whitespace-normal max-md:[&>td]:py-1">
      <TableCell className="break-words font-medium text-foreground">
        <AssetLink assetId={asset.assetId}>{asset.label}</AssetLink>
      </TableCell>
      <TableCell className="tabular-nums text-foreground md:text-right">
        <span className="text-muted-foreground md:hidden">You hold </span>
        {formatCurrency(asset.value)}
      </TableCell>
      <TableCell className="whitespace-normal md:pl-6">
        {asset.now.map((p) => (
          <p key={p.text} className="text-foreground">
            <span className="text-muted-foreground md:hidden">Now </span>
            {p.value !== undefined && <span className="tabular-nums">{formatCurrency(p.value)} </span>}
            {p.text}
          </p>
        ))}
      </TableCell>
      <TableCell className="whitespace-normal">
        {asset.pools.length === 0 ? (
          <p className="text-muted-foreground">No pool matched</p>
        ) : (
          <ul className="space-y-1">
            {asset.pools.map((r) => (
              <Pool key={r.id} rate={r} asset={asset.label} data={data} />
            ))}
          </ul>
        )}
      </TableCell>
    </TableRow>
  )
}

function Pool({ rate, asset, data }: { rate: YieldRate; asset: string; data: YieldsData }) {
  const { pool } = rate
  const name = rate.name?.toUpperCase() === asset.toUpperCase() ? undefined : rate.name
  const about = [pool?.protocol, name, pool?.chain, pool?.note, pool?.sizeUsd && usd(pool.sizeUsd)]
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 break-words text-muted-foreground">
        {about.filter(Boolean).join(' · ')}{' '}
        <span className="inline-flex flex-wrap gap-1">
          <Marks rate={rate} data={data} />
        </span>
      </span>
      <span className="shrink-0 tabular-nums text-foreground">
        {rate.rate === undefined ? 'not stated' : percent(rate.rate)}
      </span>
    </li>
  )
}
