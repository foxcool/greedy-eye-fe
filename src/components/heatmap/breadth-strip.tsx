import type { HeatmapBreadth, HeatmapBreadthLeaf } from '@/lib/api/backend-types'
import { formatChange } from './heatmap'

// Red/green is reserved for market moves; a stale quote is an attention flag.
function changeColor(change: number): string | undefined {
  if (change > 0) return 'var(--ge-up)'
  if (change < 0) return 'var(--ge-down)'
  return undefined
}

function Change({ value }: { value: number }) {
  return (
    <span className="tabular-nums" style={{ color: changeColor(value) }}>
      {formatChange(value)}
    </span>
  )
}

function StaleFlag() {
  return (
    <span
      className="rounded px-1 text-[10px] uppercase tracking-wide"
      style={{ color: 'var(--ge-attention)', background: 'var(--ge-attention-bg)' }}
      title="Priced from a quote that outlived its market"
    >
      stale
    </span>
  )
}

function Leaf({ caption, leaf }: { caption: string; leaf: HeatmapBreadthLeaf }) {
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1">
      <span>{caption}</span>
      <span className="text-foreground">{leaf.label ?? leaf.nodeId}</span>
      <Change value={leaf.changePct ?? 0} />
      {leaf.stale && <StaleFlag />}
    </span>
  )
}

/**
 * One line under the heatmap: how many holdings rose, the value-weighted
 * change and the extreme leaves. The ratio's denominator is the priced set,
 * spelled out, with unpriced holdings beside it rather than under it — see
 * HeatmapBreadth for the contract.
 */
export function BreadthStrip({ breadth }: { breadth: HeatmapBreadth }) {
  const {
    upCount = 0,
    pricedCount = 0,
    unpricedCount = 0,
    noHistoryCount = 0,
    staleCount = 0,
    weightedChangePct,
    best,
    worst,
  } = breadth

  return (
    <div
      data-testid="heatmap-breadth"
      className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground"
    >
      <span>
        <span className="text-foreground tabular-nums">{upCount}</span> up of{' '}
        <span className="tabular-nums">{pricedCount}</span> priced
      </span>
      {unpricedCount > 0 && <span>{unpricedCount} unpriced</span>}
      {noHistoryCount > 0 && <span>{noHistoryCount} without history</span>}
      {staleCount > 0 && (
        <span className="inline-flex items-center gap-1">
          {staleCount} <StaleFlag />
        </span>
      )}
      <span className="inline-flex items-center gap-1">
        <span>Weighted</span>
        {weightedChangePct === undefined ? (
          <span title="No priced holding has history in this window">—</span>
        ) : (
          <Change value={weightedChangePct} />
        )}
      </span>
      {best && <Leaf caption="Best" leaf={best} />}
      {worst && <Leaf caption="Worst" leaf={worst} />}
    </div>
  )
}
