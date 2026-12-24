import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createAccount, deleteAccount, getAccountHealth, listAccounts, setAccountDisabled, syncAccount, updateAccount, updateSystemScopes, type SyncAccountResponse } from '@/lib/api/portfolio-api'
import type { Account } from '@/lib/api/backend-types'
import { invalidatePositionReads } from './invalidate-positions'

export function useAccounts() {
  return useQuery({
    queryKey: ['accounts'],
    queryFn: () => listAccounts(),
  })
}

// Health is derived from the accounts, so it lives under their key: every
// mutation that invalidates ['accounts'] refreshes it too.
export function useAccountHealth() {
  return useQuery({
    queryKey: ['accounts', 'health'],
    queryFn: getAccountHealth,
    retry: false,
  })
}

// An account names the source of a position and, when the position has none of
// its own, decides its portfolio. So a change of the list refreshes both.
function invalidateAccountReads(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['accounts'] })
  invalidatePositionReads(qc)
}

export function useCreateAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: Parameters<typeof createAccount>[0]) => createAccount(data),
    onSuccess: () => invalidateAccountReads(qc),
  })
}

export function useUpdateAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      ...data
    }: { id: string } & Partial<Pick<Account, 'name' | 'description' | 'type' | 'data' | 'portfolioId' | 'capabilities'>>) =>
      updateAccount(id, data),
    onSuccess: () => invalidateAccountReads(qc),
  })
}

// Admin-only: system scopes need their own RPC call with an explicit update mask.
export function useUpdateSystemScopes() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, systemScopes }: { id: string; systemScopes: Account['systemScopes'] }) =>
      updateSystemScopes(id, systemScopes),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  })
}

// Invalidating ['accounts'] also reaches ['accounts', 'health']: the row and
// its badge change together. The account keeps its positions, so no figure moves.
export function useSetAccountDisabled() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, disabled }: { id: string; disabled: boolean }) => setAccountDisabled(id, disabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  })
}

export function useDeleteAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, cascade }: { id: string; cascade?: boolean }) => deleteAccount(id, cascade),
    onSuccess: () => invalidateAccountReads(qc),
  })
}

// onSynced is part of the mutation, not of one mutate call: a sync takes tens
// of seconds, and a call's own callback is dropped when its page is left.
export function useSyncAccount(onSynced?: (res: SyncAccountResponse) => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => syncAccount(id),
    onSuccess: (res) => {
      onSynced?.(res)
      invalidatePositionReads(qc)
      // A sync can end a chain's run of failures or a sweep deferral.
      qc.invalidateQueries({ queryKey: ['accounts', 'health'] })
    },
  })
}
