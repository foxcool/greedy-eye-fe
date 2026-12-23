import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  addAssetRiskFlag,
  createAsset,
  deleteAsset,
  deleteAssetExternalRef,
  deleteAssetRiskFlag,
  getAsset,
  getLatestPrice,
  getPricingStatus,
  linkAsset,
  listAssetsByIds,
  mergeAssets,
  searchAssets,
  setAssetVerdict,
  unlinkAsset,
  updateAsset,
  type AddRiskFlagInput,
} from '@/lib/api/assets-api'
import type { Asset, IdentityVerdict } from '@/lib/api/backend-types'
import { invalidatePositionReads } from './invalidate-positions'

// useAssetsByIds reads the named assets only. The key is the sorted id list, so
// the same set asked in a different order is one cache entry. Adding one id is
// a new key; the previous labels stay up meanwhile instead of the list going
// back to "Loading…".
export function useAssetsByIds(ids: string[] | undefined) {
  const key = ids ? [...new Set(ids)].sort() : undefined
  return useQuery({
    queryKey: ['assets', 'ids', key],
    queryFn: () => listAssetsByIds(key ?? []),
    enabled: key !== undefined,
    placeholderData: keepPreviousData,
  })
}

// useAssetSearch runs a server-side search, one page per verdict. Disabled
// until there is something to search for: an empty search box is not a
// request for the catalogue.
export function useAssetSearch(query: string, verdicts: IdentityVerdict[] | undefined, pageSize: number) {
  const q = query.trim()
  const enabled = q.length >= 2 || (verdicts !== undefined && verdicts.length > 0)
  return useQuery({
    queryKey: ['assets', 'search', q, verdicts, pageSize],
    enabled,
    queryFn: async () => {
      const pages = await Promise.all(
        (verdicts?.length ? verdicts : [undefined]).map((identityVerdict) =>
          searchAssets({ query: q || undefined, identityVerdict, pageSize })
        )
      )
      return { assets: pages.flatMap((p) => p.assets), truncated: pages.some((p) => p.truncated) }
    },
  })
}

// useAsset fetches one asset with all its external refs and its risk flags; the
// list query carries only the coingecko refs and no flags. Cached under its own
// key for that reason: a row from ['assets'] would satisfy the query while
// silently missing both.
export function useAsset(id: string | undefined) {
  return useQuery({
    queryKey: ['asset', id],
    queryFn: () => getAsset(id!),
    enabled: Boolean(id),
  })
}

// useLatestPrice reads the stored quote row itself, rather than the price map
// derived from heatmaps. The heatmap draws no node for a holding it could not
// value, so the map is empty for exactly the assets whose page needs to explain
// why — and an empty price beside a real position reads as "flat", not "absent".
//
// retry is off on purpose: a missing quote is the normal answer here, not a
// transient failure, and the default three attempts with backoff spend seconds
// re-asking for a row nobody stored.
export function useLatestPrice(assetId: string | undefined, baseAssetId = 'usd') {
  return useQuery({
    queryKey: ['price', 'latest', assetId, baseAssetId],
    queryFn: () => getLatestPrice(assetId!, baseAssetId),
    enabled: Boolean(assetId),
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}

// usePricingStatus reports what asking these assets' price sources has produced.
// The valuation coverage block answers the same question but lists only the
// first 50 unpriced holdings, so a page that has to explain ONE position cannot
// rely on being in that sample.
//
// retry is off for the same reason as useLatestPrice: for an asset nobody has
// asked about, an absent record is the answer, not a transient failure.
export function usePricingStatus(assetIds: string[]) {
  // Sorted so that the same set of assets is one cache entry regardless of the
  // order the caller's list happened to arrive in.
  const key = [...assetIds].sort()
  return useQuery({
    queryKey: ['pricing-status', key],
    queryFn: () => getPricingStatus(key),
    enabled: key.length > 0,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}

export function useCreateAsset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: Parameters<typeof createAsset>[0]) => createAsset(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assets'] }),
  })
}

export function useUpdateAsset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      ...data
    }: { id: string } & Partial<Pick<Asset, 'name' | 'type' | 'symbol' | 'tags'>>) =>
      updateAsset(id, data),
    // The card reads ['asset', id], not the list — editing from the card must
    // refresh the card, or the dialog closes on the old name.
    onSuccess: (_, { id }) => {
      qc.invalidateQueries({ queryKey: ['assets'] })
      qc.invalidateQueries({ queryKey: ['asset', id] })
    },
  })
}

export function useDeleteAsset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteAsset(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assets'] }),
  })
}

// usePlanMerge asks the backend what merging source into target would do. A
// plan is a read: nothing to invalidate, and an outdated one is simply asked
// again when the target changes.
export function usePlanMerge(source: Asset, target: Asset | undefined) {
  return useQuery({
    queryKey: ['asset-merge-plan', source.id, target?.id],
    queryFn: () => mergeAssets({ source, target: target!, dryRun: true }),
    enabled: Boolean(target),
    retry: false,
    staleTime: 0,
  })
}

// useMergeAssets commits a merge. Source is gone afterwards and holdings,
// prices and rules have moved, so every asset view and every read of positions,
// prices and rules is stale.
export function useMergeAssets() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ source, target }: { source: Asset; target: Asset }) =>
      mergeAssets({ source, target, dryRun: false }),
    onSuccess: () => {
      for (const key of ['assets', 'asset', 'price', 'prices', 'price-history', 'pricing-status', 'rules']) {
        qc.invalidateQueries({ queryKey: [key] })
      }
      invalidatePositionReads(qc)
    },
  })
}

// usePlanLink and usePlanUnlink ask what the write would do. Not cached past the
// dialog: a plan from an earlier opening is no evidence about the rows now.
export function usePlanLink(assetId: string, underlyingAssetId: string | undefined) {
  return useQuery({
    queryKey: ['asset-link-plan', assetId, underlyingAssetId],
    queryFn: () => linkAsset({ assetId, underlyingAssetId: underlyingAssetId!, dryRun: true }),
    enabled: Boolean(underlyingAssetId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
}

export function usePlanUnlink(assetId: string) {
  return useQuery({
    queryKey: ['asset-unlink-plan', assetId],
    queryFn: () => unlinkAsset({ assetId, dryRun: true }),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
}

// What a link changes: both cards, the link id on list rows, the holdings read
// by group, and the grouping of the map. No price, total or verdict moves.
function invalidateLinkReads(qc: QueryClient) {
  for (const key of ['asset', 'assets', 'holdings', 'heatmap']) {
    qc.invalidateQueries({ queryKey: [key] })
  }
}

export function useLinkAsset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { assetId: string; underlyingAssetId: string }) =>
      linkAsset({ ...input, dryRun: false }),
    onSuccess: () => invalidateLinkReads(qc),
  })
}

export function useUnlinkAsset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (assetId: string) => unlinkAsset({ assetId, dryRun: false }),
    onSuccess: () => invalidateLinkReads(qc),
  })
}

export function useSetAssetVerdict() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      verdict,
    }: {
      id: string
      verdict: Exclude<IdentityVerdict, 'unknown'>
    }) => setAssetVerdict(id, verdict),
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: ['assets'] })
      qc.invalidateQueries({ queryKey: ['asset', id] })
      // A quarantining verdict takes the row off the map, and the value of a
      // linked group is read from the map.
      qc.invalidateQueries({ queryKey: ['heatmap'] })
    },
  })
}

export function useAddAssetRiskFlag() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AddRiskFlagInput) => addAssetRiskFlag(input),
    // Only the single-asset query carries flags, so that is what has to refetch.
    onSuccess: (_flag, { assetId }) =>
      qc.invalidateQueries({ queryKey: ['asset', assetId] }),
  })
}

export function useDeleteAssetRiskFlag() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ assetId, id }: { assetId: string; id: string }) =>
      deleteAssetRiskFlag(assetId, id),
    onSuccess: (_void, { assetId }) =>
      qc.invalidateQueries({ queryKey: ['asset', assetId] }),
  })
}

export function useDeleteAssetExternalRef() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ assetId, id }: { assetId: string; id: string }) =>
      deleteAssetExternalRef(assetId, id),
    // The list reads carry coingecko refs too, and a row must not keep linking
    // an id the admin just removed. Holdings do not move here: the next sync
    // re-resolves the contract.
    onSuccess: (_void, { assetId }) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['asset', assetId] }),
        qc.invalidateQueries({ queryKey: ['assets'] }),
      ]),
  })
}
