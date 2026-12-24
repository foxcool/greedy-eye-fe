'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { PortfolioForm } from './portfolio-form'
import { EnterCodeButton } from '@/components/access/enter-code'
import { LeftOutBadge, SharedBadge } from '@/components/access/access-badge'
import { MarksControl } from '@/components/access/marks'
import { useReadablePortfolios } from '@/hooks/use-portfolio-access'
import { isShared } from '@/lib/portfolios/access'
import {
  useCreatePortfolio,
  useUpdatePortfolio,
} from '@/hooks/use-portfolios'
import type { Portfolio } from '@/lib/api/backend-types'

export function PortfolioList() {
  const { data: portfolios = [], marksKnown, isLoading, error } = useReadablePortfolios()
  const create = useCreatePortfolio()
  const update = useUpdatePortfolio()

  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Portfolio | null>(null)

  if (isLoading) return <p className="text-muted-foreground">Loading portfolios…</p>
  if (error) return <p className="text-destructive">Failed to load portfolios.</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold">Portfolios</h2>
        <div className="flex gap-2">
          <EnterCodeButton />
          <Button onClick={() => setCreateOpen(true)}>New Portfolio</Button>
        </div>
      </div>

      {portfolios.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-12 text-center">
          <p className="text-muted-foreground mb-4">No portfolios yet.</p>
          <Button onClick={() => setCreateOpen(true)}>Create portfolio</Button>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              {marksKnown && <TableHead>Counts</TableHead>}
              <TableHead className="max-sm:hidden">Description</TableHead>
              <TableHead className="max-sm:hidden">Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {portfolios.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">
                  <Link href={`/portfolios/${p.id}`} className="hover:underline text-foreground">
                    {p.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <SharedBadge portfolio={p} />
                    {!marksKnown && <LeftOutBadge portfolio={p} />}
                  </div>
                </TableCell>
                {marksKnown && (
                  <TableCell>
                    <MarksControl portfolio={p} compact />
                  </TableCell>
                )}
                <TableCell className="text-muted-foreground max-sm:hidden">{p.description ?? '—'}</TableCell>
                <TableCell className="text-muted-foreground text-sm max-sm:hidden">
                  {new Date(p.createdAt).toLocaleDateString()}
                </TableCell>
                <TableCell className="text-right">
                  {/* No Delete here on purpose: destructive actions live on the
                      portfolio's own Settings tab, behind its confirmation. */}
                  <div className="flex justify-end gap-2">
                    {/* The name is the same link; a phone has no room for both. */}
                    <Button variant="outline" size="sm" className="max-sm:hidden" asChild>
                      <Link href={`/portfolios/${p.id}`}>{isShared(p) ? 'Open' : 'Holdings'}</Link>
                    </Button>
                    {!isShared(p) && (
                      <Button variant="outline" size="sm" onClick={() => setEditTarget(p)}>
                        Edit
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <PortfolioForm
        open={createOpen}
        onOpenChange={setCreateOpen}
        isLoading={create.isPending}
        onSubmit={(values) =>
          create.mutate(values, { onSuccess: () => setCreateOpen(false) })
        }
      />

      <PortfolioForm
        open={editTarget !== null}
        onOpenChange={(open) => { if (!open) setEditTarget(null) }}
        initial={editTarget ?? undefined}
        isLoading={update.isPending}
        onSubmit={(values) =>
          update.mutate(
            { id: editTarget!.id, ...values },
            { onSuccess: () => setEditTarget(null) }
          )
        }
      />
    </div>
  )
}
