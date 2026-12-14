import type { LucideIcon } from 'lucide-react'

export type KpiTone = 'default' | 'gold' | 'success'

export const KPI_ICON_TONES: Record<KpiTone, string> = {
  default: 'bg-foreground/[0.06] text-foreground',
  gold: 'bg-boss-gold/15 text-boss-gold',
  success: 'bg-boss-green/15 text-boss-green',
}

export function KpiCard({
  icon: Icon,
  label,
  value,
  detail,
  tone = 'default',
}: {
  icon: LucideIcon
  label: string
  value: string | number
  detail: string
  tone?: KpiTone
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{label}</p>
        <span className={`rounded-xl p-2 ${KPI_ICON_TONES[tone]}`}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <p className="mt-3 text-2xl font-black tabular-nums text-foreground sm:text-3xl">{value}</p>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </div>
  )
}
