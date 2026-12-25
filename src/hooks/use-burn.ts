import { useQuery } from '@tanstack/react-query'
import { getBurn } from '@/lib/api/portfolio-api'
import type { GetBurnResponse } from '@/lib/api/backend-types'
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
