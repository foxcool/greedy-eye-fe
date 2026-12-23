import type { HeatmapNode, HeatmapNodeMember } from '@/lib/api/backend-types'
import { formatCurrency } from '@/lib/mocks'
import { cn } from '@/lib/utils'

/**
 * The rows behind a tile worth listing, largest first. Every leaf of the
 * default map carries members, so an ordinary tile has one: the asset itself.
 * One member that is another asset is a group too — its canonical is not held.
 */
export function groupedMembers(node: HeatmapNode): HeatmapNodeMember[] {
  const members = node.members ?? []
  if (members.length === 1 && members[0].assetId === node.assetId) return []
  return [...members].sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
}

/** Linked rows summed by one tile, each with its own size. */
export function TileMembers({ members, className }: { members: HeatmapNodeMember[]; className?: string }) {
  // A bridged copy often carries the original's ticker; the id tail tells them apart.
  const shared = (label?: string) => members.filter((m) => m.label === label).length > 1
  return (
    <div className={cn('text-xs text-muted-foreground', className)}>
      <p>Linked assets shown together</p>
      <ul aria-label="Linked assets shown together">
        {members.map((m) => (
          <li key={m.assetId} className="flex justify-between gap-4 tabular-nums">
            <span>
              {m.label ?? `…${m.assetId.slice(-8)}`}
              {m.label && shared(m.label) && ` …${m.assetId.slice(-8)}`}
            </span>
            <span>{formatCurrency(m.size ?? 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
