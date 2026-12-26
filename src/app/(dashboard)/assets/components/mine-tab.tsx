'use client'

import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { HeldAsset } from '@/hooks/use-held-assets'
import { formatCurrency, formatPercentage, formatQuantity } from '@/lib/mocks'
import { cn } from '@/lib/utils'
import { AssetCell, ExternalAssetLink, FilterPills } from './asset-cell'

type Filter = 'counted' | 'unpriced' | 'excluded' | 'all'

function matches(row: HeldAsset, q: string): boolean {
  if (!q) return true
  return (
    row.symbol.toLowerCase().includes(q) ||
    row.name.toLowerCase().includes(q) ||
    row.accounts.some((a) => a.name.toLowerCase().includes(q))
  )
}

// Valued first by value, then unpriced, then what is kept out of the total. The
// order is the question "where is my money" answered top-down; an unpriced row
// has no place in a value ranking, and pretending $0 would put it last among
// the dust where it cannot be found.
function rank(row: HeldAsset): number {
  if (row.state === 'excluded') return 2
  if (row.unpriced || row.value === undefined) return 1
  return 0
}

function byRank(a: HeldAsset, b: HeldAsset): number {
  return rank(a) - rank(b) || (b.value ?? 0) - (a.value ?? 0) || a.symbol.localeCompare(b.symbol)
}

function Where({ row }: { row: HeldAsset }) {
  const [first, ...rest] = row.accounts
  if (!first) return <span className="text-muted-foreground">—</span>
  return (
    <span title={row.accounts.map((a) => a.name).join(', ')}>
      {first.name}
      {rest.length > 0 && <span className="text-muted-foreground"> +{rest.length}</span>}
    </span>
  )
}

/**
 * Why the positions left out are left out, in one clause. Excluded and
 * "in a portfolio kept out of totals" are different facts — the second says
 * nothing about the asset or the position — so they are named apart.
 */
function outReason(row: HeldAsset): string {
  const flagged = `in a portfolio kept out of totals (${row.outOfTotalsPortfolios.join(', ')})`
  if (row.outOfTotalsPositions === 0) return 'excluded'
  if (row.excludedPositions === 0) return flagged
  return `${row.excludedPositions} excluded, ${row.outOfTotalsPositions} ${flagged}`
}

/** Counted, but some or all of it has no price. The Unpriced filter and its counts. */
export function lacksPrice(row: HeldAsset): boolean {
  return row.state !== 'excluded' && (row.unpriced || !!row.partlyUnpriced)
}

/** Why the row, or a part of it, is out of the total. */
function OutTag({ row }: { row: HeldAsset }) {
  if (row.state === 'counted') return null
  // Only by portfolio: nothing is wrong with the asset or the position.
  const byPortfolio = row.excludedPositions === 0
  const out = row.excludedPositions + row.outOfTotalsPositions
  // With a price missing as well, the value does not cover all of the rest.
  const rest = lacksPrice(row) ? '.' : '; the value covers the rest.'
  const [label, title] =
    row.state === 'excluded'
      ? [
          byPortfolio ? 'not in totals' : 'excluded',
          row.outOfTotalsPositions === 0
            ? 'Not in the total: every position of this asset is excluded.'
            : byPortfolio
              ? `Not in the total: every position of this asset is ${outReason(row)}.`
              : `Not in the total: ${outReason(row)}.`,
        ]
      : [
          byPortfolio ? 'partly not in totals' : 'partly excluded',
          row.outOfTotalsPositions === 0
            ? `${row.excludedPositions} of ${row.positions} positions are excluded${rest}`
            : `${out} of ${row.positions} positions are out of the total (${outReason(row)})${rest}`,
        ]
  return <Tag label={label} title={title} className={byPortfolio ? 'text-muted-foreground' : 'text-destructive'} />
}

/** Why what is counted has no value, or not a full one. */
function PriceTag({ row }: { row: HeldAsset }) {
  if (!lacksPrice(row)) return null
  const [label, title] = row.unpriced
    ? ['unpriced', 'Counted but not valued: no price the backend was willing to use. It is not in the total.']
    : ['partly unpriced', 'Some of this amount has no price the backend was willing to use; the value covers the rest.']
  return <Tag label={label} title={title} className="text-amber-600 dark:text-amber-400" />
}

function Tag({ label, title, className }: { label: string; title: string; className: string }) {
  return (
    <span title={title} className={cn('text-[10px] uppercase tracking-wide font-semibold', className)}>
      {label}
    </span>
  )
}

export function MineTab({ rows, isValuing }: { rows: HeldAsset[]; isValuing: boolean }) {
  const [filter, setFilter] = useState<Filter>('counted')
  const [search, setSearch] = useState('')

  const counts = useMemo(
    () => ({
      counted: rows.filter((r) => r.state !== 'excluded').length,
      unpriced: rows.filter(lacksPrice).length,
      excluded: rows.filter((r) => r.state !== 'counted').length,
      all: rows.length,
    }),
    [rows]
  )

  const q = search.trim().toLowerCase()
  const visible = rows
    .filter((r) => {
      switch (filter) {
        case 'counted':
          return r.state !== 'excluded'
        case 'unpriced':
          return lacksPrice(r)
        case 'excluded':
          return r.state !== 'counted'
        default:
          return true
      }
    })
    .filter((r) => matches(r, q))
    .sort(byRank)

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-12 text-center">
        <p className="text-muted-foreground">
          You hold nothing yet. Connect an account in Settings or add a holding to a portfolio.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Input
          placeholder="Search symbol, name or account…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="md:max-w-xs"
        />
        <FilterPills
          label="Which holdings"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'counted', label: 'In total', count: counts.counted },
            { value: 'unpriced', label: 'Unpriced', count: counts.unpriced },
            { value: 'excluded', label: 'Not in total', count: counts.excluded },
            { value: 'all', label: 'All', count: counts.all },
          ]}
        />
      </div>

      {visible.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Nothing matches.</p>
      ) : (
        <div className="rounded-lg border border-border">
          <Table className="min-w-[40rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Asset</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead className="text-right">Share</TableHead>
                <TableHead className="text-right">24h</TableHead>
                <TableHead>Held in</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => {
                const valued = row.value !== undefined
                return (
                  <TableRow
                    key={row.assetId}
                    className={cn(
                      'relative cursor-pointer',
                      row.state === 'excluded' && 'opacity-50'
                    )}
                  >
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <AssetCell
                          assetId={row.assetId}
                          asset={row.asset}
                          symbol={row.symbol}
                          name={row.name}
                        />
                        <OutTag row={row} />
                        <PriceTag row={row} />
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm tabular-nums text-secondary-foreground">
                      {row.state === 'excluded' ? '—' : formatQuantity(row.quantity)}
                    </TableCell>
                    {/* Dashes, not zeros, where there is no value: zero is a claim
                        about the market, a dash says "held, not valued". */}
                    <TableCell className="text-right font-mono tabular-nums">
                      {valued ? formatCurrency(row.value!, row.value! < 1 ? 2 : 0) : isValuing ? '…' : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {valued ? `${row.percentage!.toFixed(1)}%` : '—'}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'text-right font-mono tabular-nums',
                        row.change24h === undefined
                          ? 'text-muted-foreground'
                          : row.change24h >= 0
                            ? 'text-[var(--ge-up)]'
                            : 'text-[var(--ge-down)]'
                      )}
                    >
                      {row.change24h !== undefined ? formatPercentage(row.change24h) : '—'}
                    </TableCell>
                    <TableCell className="text-sm max-w-[18ch] truncate">
                      <Where row={row} />
                    </TableCell>
                    <TableCell className="text-right">
                      <ExternalAssetLink asset={row.asset} />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
