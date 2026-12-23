'use client'

import { useState, type ReactNode } from 'react'
import { AssetPicker, assetIdentity, assetLabel } from '@/components/asset/asset-picker'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useLinkAsset, usePlanLink, usePlanUnlink, useUnlinkAsset } from '@/hooks/use-assets'
import type { Asset, LinkedAsset } from '@/lib/api/backend-types'

interface PlanState {
  data?: { changed: boolean }
  error: Error | null
  isFetching: boolean
}

/**
 * The frame both writes share: the backend's plan first, a commit button that
 * works only beside a settled plan with something to write, and refusals in the
 * backend's own words. Mounted only while open, so nothing outlives a closing.
 */
function PlannedWriteDialog({
  title,
  description,
  children,
  plan,
  planText,
  unchangedText,
  write,
  verb,
  onCommit,
  onClose,
}: {
  title: string
  description: string
  children?: ReactNode
  /** Absent until there is something to plan. */
  plan?: PlanState
  planText: ReactNode
  unchangedText: string
  write: { error: Error | null; isPending: boolean }
  verb: { idle: string; pending: string; failed: string }
  onCommit: () => void
  onClose: () => void
}) {
  // A refetch keeps the previous plan around; only a settled one may be confirmed.
  const settled = plan && !plan.isFetching && !plan.error ? plan.data : undefined
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {children}

        {plan?.isFetching && <p className="text-sm text-muted-foreground">Planning…</p>}
        {plan && !plan.isFetching && plan.error && (
          <p role="alert" className="text-sm text-destructive">
            {verb.failed}: {plan.error.message}
          </p>
        )}
        {settled && (
          <div role="group" aria-label="Plan" className="text-sm">
            {settled.changed ? planText : unchangedText}
          </div>
        )}
        {write.error && (
          <p role="alert" className="text-sm text-destructive">
            {verb.failed}: {write.error.message}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!settled?.changed || write.isPending} onClick={onCommit}>
            {write.isPending ? verb.pending : verb.idle}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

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
