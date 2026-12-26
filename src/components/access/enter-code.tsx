'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAcceptInvitation, usePreviewInvitation, useReadablePortfolios } from '@/hooks/use-portfolio-access'
import type { PortfolioInvitationPreview } from '@/lib/api/backend-types'
import { LEVELS, isMissingCall, isNotFound, levelLabel } from '@/lib/portfolios/access'
import { MarksControl } from './marks'

function refusal(error: Error): string {
  if (isMissingCall(error)) return 'This version of the backend has no access codes.'
  if (isNotFound(error)) return 'This code does not work. It may be mistyped, used already, withdrawn, or older than 48 hours.'
  return error.message
}

export function EnterCodeButton() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Enter a code</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open somebody else&apos;s portfolio</DialogTitle>
          <DialogDescription>Enter the one-time code its owner gave you.</DialogDescription>
        </DialogHeader>
        {/* Unmounted when closed, so a code never waits in a closed dialog. */}
        <EnterCode onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** The code, then what it opens and what to know, then the access itself. */
export function EnterCode({ onShown, onDone }: {
  /** What the code opens is on screen: from here on the caller must keep this mounted. */
  onShown?: () => void
  onDone?: () => void
}) {
  const [code, setCode] = useState('')
  const [shown, setShown] = useState<PortfolioInvitationPreview>()
  const [acknowledged, setAcknowledged] = useState(false)
  const preview = usePreviewInvitation()
  const accept = useAcceptInvitation()
  const { data: portfolios } = useReadablePortfolios()

  if (accept.data) {
    const opened = portfolios?.find((p) => p.id === accept.data.id)
    return (
      <div className="space-y-3 text-sm">
        <p>“{accept.data.name}” is open to you. It counts in none of your figures until you say so:</p>
        {opened ? <MarksControl portfolio={opened} /> : <p className="text-muted-foreground">Loading…</p>}
        {onDone && <Button size="sm" onClick={onDone}>Done</Button>}
      </div>
    )
  }

  if (shown) {
    const error = accept.error
    return (
      <div className="space-y-4 text-sm">
        <dl className="divide-y divide-border rounded-lg border border-border">
          <Fact name="Portfolio">{shown.portfolioName || 'without a name'}</Fact>
          <Fact name="Owner">{shown.ownerName || 'not named'}</Fact>
          <Fact name="You">
            {levelLabel(shown.level)}. {LEVELS.find((l) => l.value === shown.level)?.means}
          </Fact>
        </dl>
        <div className="space-y-2 rounded-lg border border-border bg-ge-attention-bg p-3">
          <p className="font-medium">
            {shown.adminNotice || 'An administrator of this instance can see all your portfolios and accounts.'}
          </p>
          <p className="font-medium">The owner of this portfolio will see your full email address.</p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
            />
            I have read this
          </label>
        </div>
        {error && <p role="alert" className="text-destructive">{refusal(error)}</p>}
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={!acknowledged || accept.isPending}
            onClick={() => accept.mutate({ code: code.trim(), acknowledged })}
          >
            {accept.isPending ? 'Opening…' : 'Open the portfolio'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => { setShown(undefined); setAcknowledged(false); accept.reset() }}>
            Back
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (code.trim()) preview.mutate(code.trim(), { onSuccess: (p) => { setShown(p); onShown?.() } })
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="access-code">Code</Label>
        <Input
          id="access-code"
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          value={code}
          onChange={(e) => { setCode(e.target.value); preview.reset() }}
          aria-invalid={preview.isError}
          aria-describedby={preview.isError ? 'access-code-problem' : undefined}
        />
      </div>
      {preview.error && (
        <p id="access-code-problem" role="alert" className="text-sm text-destructive">{refusal(preview.error)}</p>
      )}
      <Button type="submit" size="sm" disabled={!code.trim() || preview.isPending}>
        {preview.isPending ? 'Checking…' : 'See what it opens'}
      </Button>
    </form>
  )
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-3 py-2">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}
