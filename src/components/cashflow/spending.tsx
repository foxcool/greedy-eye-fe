import { Fragment } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { monthLabel } from '@/lib/cashflow/period'
import { percentText, usd, type Spending } from '@/lib/cashflow/view'
import { FigureTile, Gaps, NOTHING } from './parts'

const isPositive = (decimal: string) => Number(decimal) > 0

export function SpendingTile({ period, data, error }: { period: string; data?: Spending; error?: string }) {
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
    />
  )
}

export function SpendingSection({ period, data, gaps = [], doubts = [], unreadKnown, error }: {
  period: string
  data?: Spending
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
          All your accounts outside portfolios kept out of totals: spending belongs to no portfolio.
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
            note={unreadKnown ? undefined : 'Which accounts are not read is not known: the runway did not load.'}
          />
          <Gaps label="What may make them wrong" items={doubts} />
        </>
      )}
    </section>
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
