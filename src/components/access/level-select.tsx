import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { PortfolioAccessLevel } from '@/lib/api/backend-types'
import { LEVELS } from '@/lib/portfolios/access'

export function LevelSelect({ label, value, disabled, onChange }: {
  label: string
  value: PortfolioAccessLevel
  disabled?: boolean
  onChange: (level: PortfolioAccessLevel) => void
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={(v) => onChange(v as PortfolioAccessLevel)}>
      <SelectTrigger className="w-[8.5rem]" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LEVELS.map((l) => (
          <SelectItem key={l.value} value={l.value}>
            {l.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
