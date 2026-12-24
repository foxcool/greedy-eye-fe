import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getBurn } from '@/lib/api/portfolio-api'
import { setSetting } from '@/lib/api/settings-api'
import type { GetBurnResponse } from '@/lib/api/backend-types'
import { BURN_SETTING_KEY, burnSettingValue, type ManualBurn } from '@/lib/burn'
import { DEMO_MODE } from '@/lib/config/data-source'
import { demoRunway } from '@/lib/mocks/runway'

/** One's own burn, or that of one portfolio. */
export function useBurn(portfolioId?: string, enabled = true) {
  return useQuery<GetBurnResponse>({
    // Under ['runway'], which divides by this figure: they go stale together.
    queryKey: ['runway', 'burn', portfolioId ?? null],
    enabled,
    queryFn: DEMO_MODE ? async () => demoRunway.burn! : () => getBurn(portfolioId),
  })
}

/** Sets the burn by hand; null goes back to the observed figure. */
export function useSetManualBurn() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (burn: ManualBurn | null) => setSetting(BURN_SETTING_KEY, burnSettingValue(burn)),
    // Returned, so the write ends when the figures on screen are the new ones.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['runway'] }),
  })
}
