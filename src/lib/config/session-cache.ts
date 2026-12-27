import type { QueryClient } from '@tanstack/react-query'
import type { SharedPortfolios } from '@/lib/api/access-api'
import { startNewSession } from '@/lib/auth/api'
import { inRunway, inTotal } from '@/lib/portfolios/access'

/**
 * What the query cache cannot know about itself: whose it is, and which of its
 * answers rest on portfolios that belong to somebody else.
 */
interface Session {
  shared?: SharedPortfolios
  marksSeen?: boolean
}
const sessions = new WeakMap<QueryClient, Session>()
const sessionOf = (qc: QueryClient): Session => {
  const known = sessions.get(qc) ?? {}
  sessions.set(qc, known)
  return known
}

/**
 * Forget everything read so far. Called whenever the person may change: the next
 * one must not be shown a single answer given to the last. Requests still under
 * way are disowned too.
 */
export function forgetSession(qc: QueryClient): void {
  startNewSession()
  sessions.delete(qc)
  // A write under way cannot be recalled, but its callbacks belong to this cache,
  // not to the next one.
  for (const write of qc.getMutationCache().getAll()) {
    write.setOptions({ ...write.options, onSuccess: undefined, onError: undefined, onSettled: undefined })
  }
  qc.clear()
}

/** The backend sends marks with portfolios only, so what it can do is remembered when the last one goes. */
export function marksSeen(qc: QueryClient, seenNow: boolean): boolean {
  const session = sessionOf(qc)
  if (seenNow) session.marksSeen = true
  return Boolean(session.marksSeen)
}

/** Everything added up over portfolios. */
const OVER_PORTFOLIOS = ['portfolio', 'heatmap', 'runway', 'holdings', 'cashflow', 'prices', 'payouts']

/**
 * Compare the portfolios opened to the reader with the last answer. When one that
 * counted is gone, or was opened anew and counts no more, the figures over it are
 * dropped rather than refreshed: until the new ones come there is no number, not
 * the old one with somebody else's money in it. Everything read about a portfolio
 * that is gone goes too.
 */
export function noteSharedPortfolios(qc: QueryClient, now: SharedPortfolios): void {
  const session = sessionOf(qc)
  const before = session.shared
  if (before === now) return
  session.shared = now
  if (!before) return

  const current = new Map(now.portfolios.map((p) => [p.id, p]))
  const gone = before.portfolios.filter((p) => !current.has(p.id)).map((p) => p.id)
  const lost = [...now.lostFromTotal, ...now.lostFromRunway]
  const stoppedCounting = before.portfolios.some(
    (p) => (inTotal(p) || inRunway(p)) && (!current.has(p.id) || lost.includes(p.id))
  )
  if (gone.length === 0 && !stoppedCounting) return

  void qc.resetQueries({
    predicate: ({ queryKey }) =>
      (stoppedCounting && OVER_PORTFOLIOS.includes(String(queryKey[0]))) ||
      gone.some((id) => JSON.stringify(queryKey).includes(id)),
  })
}
