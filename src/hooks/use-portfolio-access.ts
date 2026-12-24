import { useEffect, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  acceptInvitation,
  createInvitation,
  giveUpAccess,
  listPortfolioAccess,
  listSharedPortfolios,
  previewInvitation,
  revokeAccess,
  setAccessLevel,
  setPortfolioMarks,
  withdrawInvitation,
} from '@/lib/api/access-api'
import type { Portfolio, PortfolioAccessLevel, PortfolioMarks } from '@/lib/api/backend-types'
import { marksSeen, noteSharedPortfolios } from '@/lib/config/session-cache'
import { knowsMarks } from '@/lib/portfolios/access'
import { invalidatePositionReads } from './invalidate-positions'
import { usePortfolios } from './use-portfolios'

export function useSharedPortfolios() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['portfolios', 'shared'], queryFn: listSharedPortfolios })
  const { data } = query
  // The list goes stale in seconds and the figures over it in minutes, so a
  // portfolio that is gone has to take its figures with it.
  useEffect(() => {
    if (data) noteSharedPortfolios(qc, data)
  }, [qc, data])
  return query
}

const NONE: Portfolio[] = []

/** Every portfolio the reader may open: their own, then those opened to them. */
export function useReadablePortfolios() {
  const qc = useQueryClient()
  const own = usePortfolios()
  const shared = useSharedPortfolios()
  const loaded = own.data !== undefined && shared.data !== undefined
  const portfolios = useMemo(() => [...(own.data ?? NONE), ...(shared.data?.portfolios ?? NONE)], [own.data, shared.data])
  return {
    /** Undefined until both lists are there: half of them would pass for all. */
    data: loaded ? portfolios : undefined,
    marksKnown: marksSeen(
      qc,
      knowsMarks(portfolios) || Boolean(shared.data?.lostFromTotal.length || shared.data?.lostFromRunway.length)
    ),
    lostFromTotal: shared.data?.lostFromTotal ?? [],
    lostFromRunway: shared.data?.lostFromRunway ?? [],
    isLoading: own.isLoading || shared.isLoading,
    error: own.error ?? shared.error,
  }
}

/** A write was refused: the access may have changed, and reading the portfolio again makes the page say so. */
export function useRecheckAccess() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['portfolios'] })
  }
}

/** What a mark, or access gained or lost, changes: every figure over portfolios. */
function invalidateSet(qc: QueryClient) {
  invalidatePositionReads(qc)
  return Promise.all(
    ['portfolios', 'accounts', 'runway', 'cashflow', 'rules', 'prices'].map((key) => qc.invalidateQueries({ queryKey: [key] }))
  )
}

export function useSetPortfolioMarks() {
  const qc = useQueryClient()
  const recheck = useRecheckAccess()
  return useMutation({
    mutationFn: ({ id, ...marks }: { id: string } & PortfolioMarks) => setPortfolioMarks(id, marks),
    onSuccess: () => invalidateSet(qc),
    onError: recheck,
  })
}

// The client keeps what a write sent and got for minutes after its screen is
// gone. A code is a key, so the writes that carry one are not kept at all.
const KEEP_NO_CODE = 0

// --- The owner's side ---

const accessKey = (portfolioId: string) => ['portfolio-access', portfolioId]

export function usePortfolioAccess(portfolioId: string) {
  return useQuery({ queryKey: accessKey(portfolioId), queryFn: () => listPortfolioAccess(portfolioId), retry: false })
}

function useAccessWrite<T, R>(portfolioId: string, write: (input: T) => Promise<R>, gcTime?: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: write,
    gcTime,
    // On a refusal too: the list on screen is then what is out of date.
    onSettled: () => qc.invalidateQueries({ queryKey: accessKey(portfolioId) }),
  })
}

export const useCreateInvitation = (portfolioId: string) =>
  useAccessWrite(portfolioId, (level: PortfolioAccessLevel) => createInvitation(portfolioId, level), KEEP_NO_CODE)

export const useWithdrawInvitation = (portfolioId: string) =>
  useAccessWrite(portfolioId, () => withdrawInvitation(portfolioId))

export const useSetAccessLevel = (portfolioId: string) =>
  useAccessWrite(portfolioId, ({ userId, level }: { userId: string; level: PortfolioAccessLevel }) =>
    setAccessLevel(portfolioId, userId, level)
  )

export const useRevokeAccess = (portfolioId: string) =>
  useAccessWrite(portfolioId, (userId: string) => revokeAccess(portfolioId, userId))

// --- The guest's side ---

export function usePreviewInvitation() {
  return useMutation({ mutationFn: previewInvitation, gcTime: KEEP_NO_CODE })
}

export function useAcceptInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ code, acknowledged }: { code: string; acknowledged: boolean }) => acceptInvitation(code, acknowledged),
    gcTime: KEEP_NO_CODE,
    onSuccess: () => invalidateSet(qc),
  })
}

/**
 * onGivenUp comes before anything is read again: the reading finds no portfolio,
 * and the page would tell the reader that its owner withdrew the access.
 */
export function useGiveUpAccess(onGivenUp: () => void) {
  const qc = useQueryClient()
  const recheck = useRecheckAccess()
  return useMutation({
    mutationFn: giveUpAccess,
    onSuccess: () => {
      onGivenUp()
      return invalidateSet(qc)
    },
    onError: recheck,
  })
}
