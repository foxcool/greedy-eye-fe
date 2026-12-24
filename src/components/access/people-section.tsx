'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import {
  useCreateInvitation,
  usePortfolioAccess,
  useRevokeAccess,
  useSetAccessLevel,
  useWithdrawInvitation,
} from '@/hooks/use-portfolio-access'
import type { PortfolioGuest, PortfolioInvitation } from '@/lib/api/backend-types'
import { LEVEL_VIEW, LEVELS, isMissingCall, isNotFound, levelLabel } from '@/lib/portfolios/access'
import { LevelSelect } from './level-select'

const at = (iso: string | undefined) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'an unknown time'

/** Who may open the owner's portfolio, and the one-time code that lets one more person in. */
export function PeopleSection({ portfolioId }: { portfolioId: string }) {
  const access = usePortfolioAccess(portfolioId)
  // A backend without access has no such call; an administrator who does not own
  // the portfolio gets not found. Neither has anything to manage here.
  if (isMissingCall(access.error) || isNotFound(access.error)) return null

  return (
    <section className="space-y-3" aria-labelledby="people">
      <div>
        <h3 id="people" className="text-sm font-medium text-foreground">People with access</h3>
        <p className="text-sm text-muted-foreground">
          They see this portfolio&apos;s positions, income, spending and the addresses its money went to. They never see
          your keys or your other portfolios.
        </p>
      </div>
      {access.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : access.error || !access.data ? (
        <p role="alert" className="text-sm text-destructive">
          Who has access could not be read: {access.error?.message ?? 'no answer from the backend'}
        </p>
      ) : (
        <>
          {access.data.guests?.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {access.data.guests.map((g) => (
                <Guest key={g.userId} portfolioId={portfolioId} guest={g} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nobody but you.</p>
          )}
          <Code
            portfolioId={portfolioId}
            open={
              access.data.invitationExpiresAt
                ? `A code is open: ${levelLabel(access.data.invitationLevel).toLowerCase()}, until ${at(access.data.invitationExpiresAt)}.`
                : undefined
            }
          />
        </>
      )}
    </section>
  )
}

function Guest({ portfolioId, guest }: { portfolioId: string; guest: PortfolioGuest }) {
  const setLevel = useSetAccessLevel(portfolioId)
  const revoke = useRevokeAccess(portfolioId)
  const [confirming, setConfirming] = useState(false)
  const name = guest.name || 'A person without a name'
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{name}</p>
          <p className="text-xs text-muted-foreground">since {at(guest.acceptedAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <LevelSelect
            label={`Access of ${name}`}
            value={guest.level ?? LEVEL_VIEW}
            disabled={setLevel.isPending || revoke.isPending}
            onChange={(level) => setLevel.mutate({ userId: guest.userId, level })}
          />
          {!confirming && (
            <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
              Remove
            </Button>
          )}
        </div>
      </div>
      {confirming && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">
            {name} loses access with their next request. An open code stops working too.
          </p>
          <Button variant="destructive" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(guest.userId)}>
            {revoke.isPending ? 'Removing…' : 'Confirm remove'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      )}
    </li>
  )
}

function Code({ portfolioId, open }: { portfolioId: string; open?: string }) {
  const create = useCreateInvitation(portfolioId)
  const withdraw = useWithdrawInvitation(portfolioId)
  const [level, setLevel] = useState(LEVEL_VIEW)
  // Kept on this screen only: the server has a hash and cannot show it again.
  const [fresh, setFresh] = useState<PortfolioInvitation>()

  return (
    <div className="space-y-3">
      {fresh && (
        <div className="space-y-2 rounded-lg border border-border bg-ge-attention-bg p-4">
          <p className="text-sm font-medium text-foreground">Copy the code now: it is shown once.</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-background px-3 py-2 font-mono text-sm">
              {fresh.code}
            </code>
            <CopyButton value={fresh.code} />
          </div>
          <p className="text-sm text-muted-foreground">
            It lets in one person, once, within 48 hours: until {at(fresh.expiresAt)}. They enter it under Portfolios,
            Enter a code.
          </p>
          <Button size="sm" onClick={() => setFresh(undefined)}>
            Done
          </Button>
        </div>
      )}
      {open && !fresh && <p className="text-sm text-foreground">{open} It cannot be shown again.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <LevelSelect label="Access the code gives" value={level} onChange={setLevel} />
        <Button
          size="sm"
          disabled={create.isPending}
          onClick={() => create.mutate(level, { onSuccess: setFresh })}
        >
          {create.isPending ? 'Creating…' : open ? 'Replace the code' : 'Create a code'}
        </Button>
        {open && (
          <Button
            size="sm"
            variant="outline"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate(undefined, { onSuccess: () => setFresh(undefined) })}
          >
            Withdraw the code
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {LEVELS.find((l) => l.value === level)!.means} A code works once, for 48 hours. A new one replaces the one before.
      </p>
      {create.error && (
        <p role="alert" className="text-sm text-destructive">
          No code was created: {create.error.message}
        </p>
      )}
    </div>
  )
}
