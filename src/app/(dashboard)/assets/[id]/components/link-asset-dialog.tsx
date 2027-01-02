'use client'

import { useState } from 'react'
import { AssetPicker, assetIdentity, assetLabel } from '@/components/asset/asset-picker'
import { PlannedWriteDialog } from '@/components/planned-write-dialog'
import { Button } from '@/components/ui/button'
import { useLinkAsset, usePlanLink, usePlanUnlink, useUnlinkAsset } from '@/hooks/use-assets'
import type { Asset, LinkedAsset } from '@/lib/api/backend-types'

/** Links this asset, as a member, to the canonical asset the admin picks. */
export function LinkAssetDialog({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const [target, setTarget] = useState<Asset>()
  const plan = usePlanLink(asset.id, target?.id)
  const link = useLinkAsset()
  // Named as the backend answered, not as the picker listed them.
  const member = plan.data?.asset ?? asset
  const canonical = plan.data?.underlying ?? target

  return (
    <PlannedWriteDialog
      title={`Link ${assetLabel(asset)} to…`}
      description="For another row of the same real asset, one to one. Linking is not merging: both rows stay, nothing moves between them, and the link can be removed. To fold a duplicate into another row, use Merge instead."
      plan={target && plan}
      planText={
        <>
          <strong>{assetLabel(member)}</strong> will be shown together with{' '}
          <strong>{canonical && assetLabel(canonical)}</strong>, its canonical asset, for every user.
          Each keeps its own price, verdict and holdings.
        </>
      }
      unchangedText="These two are linked already; there is nothing to write."
      write={link}
      verb={{ idle: 'Link', pending: 'Linking…', failed: 'Cannot link' }}
      onCommit={() =>
        target &&
        link.mutate({ assetId: asset.id, underlyingAssetId: target.id }, { onSuccess: onClose })
      }
      onClose={onClose}
    >
      {target ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>
            To <strong>{assetLabel(target)}</strong>
            <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{assetIdentity(target)}</span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={link.isPending}
            onClick={() => {
              setTarget(undefined)
              link.reset()
            }}
          >
            Change
          </Button>
        </div>
      ) : (
        <AssetPicker
          aria-label="Search the canonical asset"
          exclude={new Set([asset.id])}
          showIdentity
          onSelect={setTarget}
        />
      )}
    </PlannedWriteDialog>
  )
}

/** Removes a member's link; opened from either side of it. */
export function UnlinkAssetDialog({ member, onClose }: { member: LinkedAsset; onClose: () => void }) {
  const plan = usePlanUnlink(member.id)
  const unlink = useUnlinkAsset()
  const canonicalId = plan.data?.previousUnderlyingAssetId

  return (
    <PlannedWriteDialog
      title={`Unlink ${assetLabel(member)}?`}
      description="Both rows stay in the catalogue with their own price, verdict and holdings; they are only no longer shown together."
      plan={plan}
      planText={
        <>
          The link from <strong>{assetLabel(member)}</strong> ({assetIdentity(member)}) to its
          canonical asset{canonicalId && ` …${canonicalId.slice(-8)}`} will be removed for every user.
        </>
      }
      unchangedText="This asset has no link any more; there is nothing to write."
      write={unlink}
      verb={{ idle: 'Unlink', pending: 'Unlinking…', failed: 'Cannot unlink' }}
      onCommit={() => unlink.mutate(member.id, { onSuccess: onClose })}
      onClose={onClose}
    />
  )
}
