import { Fragment } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { monthLabel } from '@/lib/cashflow/period'
import { count, taxText, usd, type Income, type IncomeRow, type Money } from '@/lib/cashflow/view'
import { FigureTile, Gaps, NOTHING } from './parts'

const NO_PRICE = 'no price'

export function IncomeTile({ period, data, unread, error }: {
  period: string
  data?: Income
  /** Accounts not read; undefined when that is not known. */
  unread?: number
  error?: string
}) {
  const events = data?.unvaluedEvents.length ?? 0
  const empty = data?.months.length === 0
  return (
    <FigureTile
      title="Net income"
      period={period}
      loading={!data}
      error={error}
      value={data && (empty ? NOTHING : data.unknown ? NO_PRICE : usd(data.net))}
      lines={data && !empty && !data.unknown ? [`gross ${usd(data.gross)}`, `tax ${taxText(data.tax)}`] : []}
      gaps={[
        ...(events > 0 ? [`${count(events, 'event')} without a price, not in the sum`] : []),
        ...(unread ? [`${count(unread, 'account')} not read`] : []),
      ]}
    />
  )
}

export function IncomeSection({ period, data, unread, unreadError, foreign, error }: {
  period: string
  data?: Income
  unread?: string[]
  unreadError?: string
  /** Whether the sums are over somebody else's portfolio, in part or alone: if its accounts were read is not for the reader to see. */
  foreign?: 'part' | 'all'
  error?: string
}) {
  return (
    <section aria-label="Income by month" className="space-y-3">
      <h2 className="text-lg font-medium text-foreground">Income by month</h2>
      {error ? (
        <p role="alert" className="text-sm text-destructive">Income unavailable: {error}</p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          {data.months.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No income is on record for {period}.
            </p>
          ) : (
            <IncomeTable data={data} />
          )}
          <Gaps
            label="Not in these sums"
            items={[
              ...data.unvaluedEvents.map((e) => `No price on its date: ${e}`),
              ...(unread ?? []),
              ...(unreadError ? [`Whether every account was read is not known: ${unreadError}`] : []),
            ]}
            note={
              foreign === 'all'
                ? 'Whether every account of this portfolio was read is for its owner to see.'
                : `Accounts whose income is never read are not named here: the backend does not say which they are.${
                    foreign ? ' Whether every account of the portfolios shared with you was read is for their owners to see.' : ''
                  }`
            }
          />
          <Gaps label="In the sums, payer not in the catalogue" items={data.unresolvedPayers} />
        </>
      )}
    </section>
  )
}

function IncomeTable({ data }: { data: Income }) {
  return (
    <div className="rounded-lg border border-border">
      <Table aria-label="Income by month">
        <TableHeader>
          <TableRow>
            <TableHead>Paid</TableHead>
            <TableHead className="text-right max-sm:hidden">Gross</TableHead>
            <TableHead className="text-right max-sm:hidden">Tax</TableHead>
            <TableHead className="text-right">Net</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.months.map((m) => (
            <Fragment key={m.month}>
              <TableRow className="bg-muted/50 font-medium">
                <th scope="rowgroup" className="p-2 text-left align-top font-medium text-foreground">{monthLabel(m.month)}</th>
                <Figures of={m} />
              </TableRow>
              {m.rows.map((r) => (
                <TableRow key={r.key}>
                  <TableCell className="align-top">
                    <p className="text-foreground">{r.label}</p>
                    <Caption row={r} />
                  </TableCell>
                  <Figures of={r} noGross={r.untiedTax} />
                </TableRow>
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function Caption({ row }: { row: IncomeRow }) {
  const missing = row.unvalued > 0 && `${count(row.unvalued, 'event')} without a price`
  const text = [row.paid, missing].filter(Boolean).join(' · ')
  return text ? <p className="text-xs text-muted-foreground tabular-nums">{text}</p> : null
}

/** The three figures; on a phone gross and tax move under the net. */
function Figures({ of, noGross }: { of: Money; noGross?: boolean }) {
  if (of.unknown) {
    return (
      <>
        <TableCell className="text-right align-top text-muted-foreground max-sm:hidden">—</TableCell>
        <TableCell className="text-right align-top text-muted-foreground max-sm:hidden">—</TableCell>
        <TableCell className="text-right align-top text-muted-foreground">{NO_PRICE}</TableCell>
      </>
    )
  }
  const gross = noGross ? '—' : usd(of.gross)
  return (
    <>
      <TableCell className="text-right align-top tabular-nums max-sm:hidden">{gross}</TableCell>
      <TableCell className="text-right align-top tabular-nums text-muted-foreground max-sm:hidden">{taxText(of.tax)}</TableCell>
      <TableCell className="text-right align-top tabular-nums text-foreground">
        {usd(of.net)}
        <div className="text-xs font-normal text-muted-foreground sm:hidden">
          {!noGross && <p>gross {gross}</p>}
          <p>tax {taxText(of.tax)}</p>
        </div>
      </TableCell>
    </>
  )
}
