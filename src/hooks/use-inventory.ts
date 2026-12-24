import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listAccounts, listHoldings } from '@/lib/api/portfolio-api'
import { USE_BACKEND } from '@/lib/config/data-source'
import { guestAccounts, inTotal, isShared } from '@/lib/portfolios/access'
import { useAccounts } from './use-accounts'
import { useReadablePortfolios } from './use-portfolio-access'

/**
 * What the reader has, position by position: all of their own, and those of other
 * people's portfolios they count in their total. The values the summary gives are
 * over the latter too, so a list without them would put a value beside fewer
 * units than it covers. Raw on purpose: exclusions are for the caller to read.
 */
export function useInventory(assetId?: string) {
  const portfolios = useReadablePortfolios()
  const guests = portfolios.data?.filter((p) => isShared(p) && inTotal(p))
  const ids = guests?.map((p) => p.id)

  // The reader's own do not wait for anything: with the portfolios unread there
  // are still positions to show, only not to say where they count.
  const ownAccounts = useAccounts()
  const ownHoldings = useQuery({
    // Under ['holdings'], so every holding write refreshes it.
    queryKey: ['holdings', 'inventory', 'own', assetId ?? null],
    queryFn: () => listHoldings({ assetId }),
    enabled: USE_BACKEND,
  })
  const guestAccountsQuery = useQuery({
    // The names are in the key: an account is labelled with its owner's.
    queryKey: ['accounts', 'of', guests?.map((p) => [p.id, p.ownerName ?? null])],
    queryFn: async () =>
      (await Promise.all(guests!.map(async (p) => guestAccounts(p, await listAccounts(p.id))))).flat(),
    enabled: USE_BACKEND && guests !== undefined,
  })
  const guestHoldings = useQuery({
    queryKey: ['holdings', 'inventory', ids, assetId ?? null],
    queryFn: async () =>
      (await Promise.all(ids!.map((portfolioId) => listHoldings({ portfolioId, assetId })))).flat(),
    enabled: USE_BACKEND && ids !== undefined,
  })

  const accounts = useMemo(
    () => ownAccounts.data && [...ownAccounts.data, ...(guestAccountsQuery.data ?? [])],
    [ownAccounts.data, guestAccountsQuery.data]
  )
  const holdings = useMemo(
    () => ownHoldings.data && [...ownHoldings.data, ...(guestHoldings.data ?? [])],
    [ownHoldings.data, guestHoldings.data]
  )
  const membershipError = portfolios.error ?? ownAccounts.error ?? guestAccountsQuery.error
  return {
    portfolios: portfolios.data,
    accounts,
    holdings,
    /** Accounts of other people: nothing about their positions is the reader's to change. */
    foreignAccountIds: new Set(guestAccountsQuery.data?.map((a) => a.id)),
    /** Everything is read. Until then `holdings` may be the reader's own alone. */
    complete:
      portfolios.data !== undefined &&
      ownAccounts.data !== undefined &&
      guestAccountsQuery.data !== undefined &&
      ownHoldings.data !== undefined &&
      guestHoldings.data !== undefined,
    /** Why it is not known which portfolio a position is in. */
    membershipError,
    error: membershipError ?? ownHoldings.error ?? guestHoldings.error,
  }
}
