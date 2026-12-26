'use client'

import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useInventory } from '@/hooks/use-inventory'
import { useUpdateHolding } from '@/hooks/use-holdings'
import { useLatestPrice, usePricingStatus } from '@/hooks/use-assets'
import { usePortfolio } from '@/hooks/use-portfolio'
import { holdingToDecimal, type Asset } from '@/lib/api/backend-types'
import { refsOnChain, truncateAddress } from '@/lib/assets/links'
import { scaleConflicts } from '@/lib/assets/scale-conflicts'
import {
  holdingPortfolio,
  holdingStatus,
  pricingLookup,
  statusExplanation,
  statusLabel,
  type ValuationStatus,
} from '@/lib/assets/valuation-status'
import { formatCurrency, formatQuantity } from '@/lib/mocks'
import { EmptyPanel, Section } from './section'

const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  ACCOUNT_TYPE_WALLET: 'Wallet',
  ACCOUNT_TYPE_EXCHANGE: 'Exchange',
  ACCOUNT_TYPE_MANUAL: 'Manual',
  ACCOUNT_TYPE_BROKER: 'Broker',
}

function BoundVia({
  refs,
  chainScoped,
}: {
  refs: ReturnType<typeof refsOnChain>
  chainScoped: boolean
}) {
  if (!chainScoped) return <span className="text-muted-foreground">—</span>
  if (refs.length === 0) {
    // Not "native": the chain's own coin has no contract, but neither does a
    // token matched by symbol before bindings existed. Saying which would be a
    // guess.
    return (
      <span
        className="text-muted-foreground"
        title="no contract on this chain is bound to this asset"
      >
        no binding
      </span>
    )
  }
  return (
    <span className="flex flex-col font-mono text-xs">
      {refs.map((r) => (
        <span key={r.id} title={r.ref}>
          {truncateAddress(r.ref)}
          <span className="ml-1 font-sans text-muted-foreground">{r.origin}</span>
        </span>
      ))}
    </span>
  )
}

export function HoldingsSection({ asset }: { asset: Asset }) {
  const inventory = useInventory(asset.id)
  const { holdings = [], complete } = inventory
  const { data: price } = useLatestPrice(asset.id)
  const { data: summary } = usePortfolio()
  // The holdings listed here are raw — every portfolio — while the summary leaves out
  // the ones flagged out of totals; the flag is what tells the two apart.
  const accounts = inventory.accounts ?? []
  const portfolios = inventory.portfolios ?? []
  // holdingPortfolio falls back to the account's portfolio, so both lists are
  // inputs to the status. An empty list while one is loading or failed would
  // read as "no flagged portfolio found" and assert "In total" without evidence.
  const membershipFailed = Boolean(inventory.membershipError)
  const membershipResolved = complete
  // The coverage list stops at 50 unpriced holdings while counting them all, so
  // this page's asset is usually outside it. Asked per asset, the same evidence
  // is not capped.
  const { data: pricingStatuses, isSuccess: pricingResolved } = usePricingStatus([asset.id])
  const update = useUpdateHolding()

  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const portfolioById = new Map(portfolios.map((p) => [p.id, p]))
  const unitPrice = price ? holdingToDecimal(price.last, price.decimals) : undefined

  // A positive signal only: the heatmap behind this list caps nothing, unlike
  // the coverage disclosure list.
  const pricedIds = new Set(summary?.holdings.find((h) => h.assetId === asset.id)?.pricedIds)

  const pricing = pricingLookup(asset.id, pricingStatuses, pricingResolved)

  const statusOf = (h: (typeof holdings)[number]): ValuationStatus => {
    if (membershipFailed) return { kind: 'not-determined' }
    if (!membershipResolved) return { kind: 'pending' }
    return holdingStatus(
      h,
      asset,
      summary?.coverage,
      pricedIds.has(h.id),
      pricing,
      holdingPortfolio(h, accountById, portfolioById)
    )
  }

  // Scale is a property of a contract, not of an asset: bridged USDT is 6
  // decimals on Ethereum and 18 on BSC, and an exchange reports its own. Only on
  // ONE chain is a second scale proof that two different tokens were collapsed
  // onto this identity.
  const conflicts = scaleConflicts(holdings)

  // Deduplicated: three positions kept out of the total for the same reason are
  // one fact stated once. Repeating an identical sentence per row reads as three
  // separate problems and trains the eye to skip the paragraph.
  const explanations = [
    ...new Set(
      holdings.map((h) =>
        statusExplanation(statusOf(h))
      )
    ),
  ]

  return (
    <Section
      title="Your positions"
      description="An asset is not owned by a wallet: it may sit in several accounts, or in none. These are the positions you hold in it."
    >
      {/* A part that was not read must not pass for "none". */}
      {inventory.error && (
        <p role="alert" className="text-sm text-destructive">
          Not every position could be read: {inventory.error.message}
        </p>
      )}
      {holdings.length === 0 && !complete ? (
        !inventory.error && <p className="text-sm text-muted-foreground">Loading positions…</p>
      ) : holdings.length === 0 ? (
        <EmptyPanel>You hold none of this asset.</EmptyPanel>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Chain</TableHead>
                <TableHead>Bound via</TableHead>
                <TableHead>Liquidity</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead className="text-right">Value at last quote</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">In total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holdings.map((h) => {
                const account = accountById.get(h.accountId)
                const qty = holdingToDecimal(h.amount, h.decimals)
                const status = statusOf(h)
                const counted = status.kind === 'counted'
                return (
                  <TableRow key={h.id} className={status.kind !== 'counted' ? 'opacity-40' : undefined}>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">
                          {account?.name ?? `account ${truncateAddress(h.accountId)}`}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {account ? (ACCOUNT_TYPE_LABEL[account.type] ?? account.type) : 'unknown account'}
                          {account?.data?.address && ` · ${truncateAddress(account.data.address)}`}
                        </span>
                      </div>
                    </TableCell>
                    {/* Empty chain is a real value meaning "not chain-scoped".
                        It never means Ethereum. */}
                    <TableCell className="text-sm">
                      {h.chain || (
                        <span
                          className="text-muted-foreground"
                          title="exchange balance or manual entry — this position is not chain-scoped"
                        >
                          off-chain
                        </span>
                      )}
                    </TableCell>
                    {/* The contract that routes this position to this asset —
                        the thing to compare when two rows disagree on scale.
                        Unbinding it lives under Links, next to the identity. */}
                    <TableCell className="text-sm">
                      <BoundVia refs={refsOnChain(asset, h.chain)} chainScoped={!!h.chain} />
                    </TableCell>
                    {/* Nor is empty liquidity a synonym for liquid. Without this
                        column two rows differing only by staked/liquid look like
                        a duplicate and invite someone to "fix" it. */}
                    <TableCell className="text-sm">
                      {h.liquidity || (
                        <span
                          className="text-muted-foreground"
                          title="the source could not partition this balance — not a claim that it is spendable"
                        >
                          unpartitioned
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQuantity(qty)}
                      <span className="ml-1 text-xs text-muted-foreground">
                        ·{h.decimals ?? 0}d
                      </span>
                    </TableCell>
                    {/* Shown even when the row is out of the total. The reader
                        arrived holding this number and asking about it; hiding it
                        means the page cannot answer. The tag is the fix, not the
                        omission. */}
                    <TableCell
                      className={`text-right tabular-nums ${counted ? '' : 'text-muted-foreground'}`}
                    >
                      {unitPrice === undefined ? '—' : formatCurrency(qty * unitPrice, 2)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {statusLabel(status)}
                    </TableCell>
                    <TableCell className="text-right">
                      {!inventory.foreignAccountIds.has(h.accountId) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={update.isPending}
                          onClick={() => update.mutate({ id: h.id, excluded: !h.excluded })}
                        >
                          {h.excluded ? 'Include' : 'Exclude'}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>

          {conflicts.map(({ chain, scales }) => (
            <p key={chain} className="text-sm text-destructive">
              On {chain}, this asset is recorded at two scales ({scales.join(', ')} decimals). One
              contract has one scale, so two different tokens were collapsed onto this identity.
              Compare the contracts under &ldquo;Bound via&rdquo;; an admin can unbind the wrong one
              under Links, and the next sync splits it off.
            </p>
          ))}

          <div className="space-y-1">
            {explanations.map((text) => (
              <p key={text} className="text-sm text-muted-foreground">
                {text}
              </p>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            Chain and liquidity describe the position. A blank chain means the position is not
            chain-scoped, not that it is on Ethereum.
          </p>
        </>
      )}
    </Section>
  )
}
