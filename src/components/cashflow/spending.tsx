import { Fragment } from 'react'
import Link from 'next/link'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { monthLabel } from '@/lib/cashflow/period'
import { SWAPS_ID } from '@/lib/cashflow/swaps'
import { percentText, usd, type Spending } from '@/lib/cashflow/view'
import { FigureTile, Gaps, NOTHING } from './parts'

const isPositive = (decimal: string) => Number(decimal) > 0

export function SpendingTile({ period, data, swaps, swapsListed, error }: {
  period: string
  data?: Spending
  /** How much of it may be swaps that came back, in words. */
  swaps?: string
  /** Whether the reader has a list of them on the page. */
  swapsListed: boolean
  error?: string
}) {
  return (
    <FigureTile
      title="Spending"
      period={period}
      loading={!data}
      error={error}
      value={data && (data.months.length === 0 ? NOTHING : usd(data.value))}
      lines={data && isPositive(data.oneOff) ? [`of it one-off ${usd(data.oneOff)}`] : []}
      gaps={
        data && isPositive(data.unclassified)
          ? [`${percentText(data.unclassifiedShare ?? 0)} not classified (${usd(data.unclassified)}), may be transfers`]
          : []
      }
    >
      {swaps && (
        <p className="text-ge-attention">
          {swaps}
          {swapsListed && <>. <Link href={`#${SWAPS_ID}`} className="underline underline-offset-2">See the list</Link></>}
        </p>
      )}
    </FigureTile>
  )
}

export function SpendingSection({ period, data, whose, transfers, gaps = [], doubts = [], unreadKnown, error }: {
  period: string
  data?: Spending
  /** Whose spending this is, in a sentence. */
  whose: string
  transfers?: { summary: string; latest: string[] }
  gaps?: string[]
  doubts?: string[]
  /** Whether the list of accounts nobody reads has loaded. */
  unreadKnown: boolean
  error?: string
}) {
  return (
    <section aria-label="Spending by month" className="space-y-3">
      <div>
        <h2 className="text-lg font-medium text-foreground">Spending by month</h2>
        <p className="text-xs text-muted-foreground">
          {whose}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">Spending unavailable: {error}</p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          {data.months.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No spending is on record for {period}.
            </p>
          ) : (
            <SpendingTable data={data} />
          )}
          <Gaps
            label="Not in these sums"
            items={gaps}
            note={unreadKnown ? undefined : 'Which accounts are not read is not known: the burn did not load.'}
          />
          {transfers && <Transfers {...transfers} />}
          <Gaps label="What may make them wrong" items={doubts} />
        </>
      )}
    </section>
  )
}

function Transfers({ summary, latest }: { summary: string; latest: string[] }) {
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p className="font-medium text-foreground">Left out: {summary}.</p>
      {latest.length > 0 && (
        <details>
          <summary className="cursor-pointer hover:text-foreground">Which transfers</summary>
          <ul className="mt-1 space-y-0.5 break-all">
            {latest.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function SpendingTable({ data }: { data: Spending }) {
  return (
    <div className="rounded-lg border border-border">
      <Table aria-label="Spending by month">
        <TableHeader>
          <TableRow>
            <TableHead>Category</TableHead>
            <TableHead className="text-right">Spent</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.months.map((m) => (
            <Fragment key={m.month}>
              <TableRow className="bg-muted/50 font-medium">
                <th scope="rowgroup" className="p-2 text-left font-medium text-foreground">
                  {monthLabel(m.month)}
                  {(m.unclassifiedShare ?? 0) > 0 && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {percentText(m.unclassifiedShare!)} not classified
                    </span>
                  )}
                </th>
                <TableCell className="text-right align-top tabular-nums text-foreground">{usd(m.value)}</TableCell>
              </TableRow>
              {m.rows.map((r) => (
                <TableRow key={r.key}>
                  <TableCell>
                    <p className={r.unclassified ? 'text-muted-foreground' : 'text-foreground'}>{r.label}</p>
                    {r.notes.length > 0 && <p className="text-xs text-muted-foreground">{r.notes.join(' · ')}</p>}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums text-foreground">{usd(r.value)}</TableCell>
                </TableRow>
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
