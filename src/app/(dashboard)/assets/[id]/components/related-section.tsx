'use client'

import { useState } from 'react'
import { AssetLink } from '@/components/asset/asset-link'
import { assetIdentity, assetLabel } from '@/components/asset/asset-picker'
import { Button } from '@/components/ui/button'
import { useAssetsByIds } from '@/hooks/use-assets'
import { useBalanceHeatmap } from '@/hooks/use-heatmap'
import { useReadablePortfolios } from '@/hooks/use-portfolio-access'
import { useHoldingsQuery } from '@/hooks/use-holdings'
import type { Asset, LinkedAsset } from '@/lib/api/backend-types'
import { formatExact, groupPosition } from '@/lib/assets/group-position'
import { useAuth } from '@/lib/auth/auth-context'
import { formatCurrency } from '@/lib/mocks'
import { VerdictBadge } from '../../components/verdict-badge'
import { LinkAssetDialog, UnlinkAssetDialog } from './link-asset-dialog'
import { Facts, Row, Section } from './section'

/**
 * The other catalogue rows that are the same real thing as this one, and what
 * the reader holds in all of them together.
 *
 * A link only groups. The rows keep their own price, verdict and holdings, and
 * no wording here may suggest otherwise or read as a merge, which deletes a row.
 *
 * `asset` must come from GetAsset, the only read that loads both sides of a
 * link (see Asset.members). Links are catalogue identity, so writing one is
 * admin-only on the backend and not offered to anyone else.
 */
export function RelatedSection({ asset }: { asset: Asset }) {
  const { isAdmin } = useAuth()
  const [linking, setLinking] = useState(false)

  const canonicalId = asset.underlyingAssetId || asset.underlying?.id
  const members = asset.members ?? []
  const grouped = Boolean(canonicalId) || members.length > 0
  if (!grouped && !isAdmin) return null

  return (
    <Section
      title="Related"
      description="Catalogue rows for the same real asset, such as a bridged copy or a listing on another venue. They are shown together and stay separate: each keeps its own price, verdict and holdings."
      action={
        // A member has its link already and a canonical asset cannot become a
        // member; the backend refuses both.
        isAdmin && !grouped ? (
          <Button variant="outline" size="sm" onClick={() => setLinking(true)}>
            Link to an asset…
          </Button>
        ) : undefined
      }
    >
      {grouped && (
        <>
          <div className="rounded-lg border border-border divide-y divide-border">
            {canonicalId && (
              <RelatedRow role="Canonical asset" id={canonicalId} linked={asset.underlying} member={asset} isAdmin={isAdmin} />
            )}
            {members.map((m) => (
              <RelatedRow key={m.id} role="Linked asset" id={m.id} linked={m} member={m} isAdmin={isAdmin} />
            ))}
          </div>
          <GroupPositionFacts canonicalId={canonicalId || asset.id} />
        </>
      )}
      {linking && <LinkAssetDialog asset={asset} onClose={() => setLinking(false)} />}
    </Section>
  )
}

function RelatedRow({
  role,
  id,
  linked,
  member,
  isAdmin,
}: {
  role: string
  id: string
  /** Absent when the backend could not load the other side. */
  linked?: LinkedAsset
  /** The side of this link that points at the other, the one an unlink names. */
  member: LinkedAsset
  isAdmin: boolean
}) {
  const [unlinking, setUnlinking] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{role}</p>
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
          <AssetLink assetId={id}>{linked ? assetLabel(linked) : `Asset …${id.slice(-8)}`}</AssetLink>
          <VerdictBadge verdict={linked?.identityVerdict} />
        </div>
        {/* A market can be a contract address, one unbreakable word wider than a phone. */}
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {linked ? assetIdentity(linked) : 'Its details did not load.'}
        </p>
      </div>
      {isAdmin && (
        <Button variant="ghost" size="sm" onClick={() => setUnlinking(true)}>
          Unlink
        </Button>
      )}
      {unlinking && <UnlinkAssetDialog member={member} onClose={() => setUnlinking(false)} />}
    </div>
  )
}

/** Mounted for a group only: without a canonical id the holdings read has no filter. */
function GroupPositionFacts({ canonicalId }: { canonicalId: string }) {
  // The same set the map's sizes are over, or the value and the quantity would
  // speak of different positions.
  const { data: portfolios, marksKnown } = useReadablePortfolios()
  const holdings = useHoldingsQuery(
    portfolios
      ? { canonicalAssetId: canonicalId, ...(marksKnown ? { inMyTotal: true } : { omitExcludedFromTotals: true }) }
      : {}
  )
  // Names and current verdicts of what is held: a member's card knows only its
  // canonical asset, not the other members.
  const assets = useAssetsByIds(holdings.data?.map((h) => h.assetId))
  const heatmap = useBalanceHeatmap()

  if (holdings.error || assets.error) {
    return <p className="text-sm text-destructive">Your position in the group could not be loaded.</p>
  }
  if (!holdings.data || !assets.data) {
    return <p className="text-sm text-muted-foreground">Loading your position in the group…</p>
  }

  const position = groupPosition(holdings.data, assets.data, heatmap.data)
  const nameOf = (id: string) => {
    const a = assets.data.find((x) => x.id === id)
    return a?.symbol ?? a?.name ?? `…${id.slice(-8)}`
  }

  return (
    <div className="space-y-2">
      {position.holdings === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing you hold in this group counts toward your totals.</p>
      ) : (
        <Facts>
          <Row label="Quantity, whole group">
            <span className="tabular-nums break-all">{formatExact(position.quantity)}</span>
          </Row>
          <Row label="Value, whole group">
            {/* The error first: a failed refresh keeps the previous map, and its
                value would sit beside a newer quantity. */}
            {heatmap.error ? (
              <span className="font-normal text-muted-foreground">could not be loaded</span>
            ) : !heatmap.data ? (
              '…'
            ) : (
              <>
                <span className="tabular-nums">
                  {position.value === undefined ? '—' : formatCurrency(position.value, 2)}
                </span>
                {position.unpriced.length > 0 && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    without{' '}
                    {position.unpriced
                      .map((u) => `${formatExact(u.quantity)} ${nameOf(u.assetId)}`)
                      .join(', ')}
                    : no usable price
                  </span>
                )}
              </>
            )}
          </Row>
        </Facts>
      )}
      {position.excluded > 0 && (
        <p className="text-xs text-muted-foreground">
          {position.excluded === 1 ? '1 holding' : `${position.excluded} holdings`} excluded from totals{' '}
          {position.excluded === 1 ? 'is' : 'are'} not in these figures.
        </p>
      )}
    </div>
  )
}
