import type { ReactNode } from 'react'
import { WidgetCard } from '@/components/macro'

// Red and green are for market moves, so neither income nor tax has a colour.

/** A period with no records: a zero would claim that nothing was paid. */
export const NOTHING = 'none on record'

/** One headline figure and the lines that qualify it. */
export function FigureTile({
  title,
  period,
  value,
  lines,
  gaps,
  loading,
  error,
  children,
}: {
  title: string
  period: string
  value?: string
  lines: string[]
  /** What the figure leaves out. */
  gaps: string[]
  loading: boolean
  error?: string
  /** Said last, under what the figure leaves out. */
  children?: ReactNode
}) {
  return (
    <WidgetCard title={title} note={period} loading={loading && !error}>
      {error ? (
        <p role="alert" className="text-sm text-ge-attention">
          Unavailable: {error}
        </p>
      ) : (
        <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
          <p className="text-2xl font-bold text-foreground">{value}</p>
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
          {gaps.map((g) => (
            <p key={g} className="text-ge-attention">
              {g}
            </p>
          ))}
          {children}
        </div>
      )}
    </WidgetCard>
  )
}

const SHOWN = 5

/** The foot of a table: what its sums leave out. Never cut without a word. */
export function Gaps({ label, items, note }: { label: string; items: string[]; note?: string }) {
  const rest = items.slice(SHOWN)
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {items.length > 0 && (
        <>
          <p className="font-medium text-ge-attention">{label}</p>
          <Lines items={items.slice(0, SHOWN)} />
          {rest.length > 0 && (
            <details>
              <summary className="cursor-pointer hover:text-foreground">{rest.length} more</summary>
              <Lines items={rest} />
            </details>
          )}
        </>
      )}
      {note && <p>{note}</p>}
    </div>
  )
}

function Lines({ items }: { items: string[] }) {
  return (
    <ul className="space-y-0.5">
      {items.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  )
}
