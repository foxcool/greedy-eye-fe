'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface PlanState {
  data?: { changed: boolean }
  error: Error | null
  isFetching: boolean
}

/**
 * The frame of a write that is planned first: the backend's plan first, a commit button that
 * works only beside a settled plan with something to write, and refusals in the
 * backend's own words. Mounted only while open, so nothing outlives a closing.
 */
export function PlannedWriteDialog({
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
  onCloseAutoFocus,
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
  /** Where the focus goes after closing; with nothing said it is lost to the page. */
  onCloseAutoFocus?: () => void
}) {
  // A refetch keeps the previous plan around; only a settled one may be confirmed.
  const settled = plan && !plan.isFetching && !plan.error ? plan.data : undefined
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* A name is any length and may have no spaces. */}
      <DialogContent className="[overflow-wrap:anywhere]" onCloseAutoFocus={onCloseAutoFocus}>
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
