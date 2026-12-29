import { Check } from 'lucide-react'
import type { LogisticsJob } from '../../types'
import { logisticsHandlerName } from '../../lib/logisticsUi'

const STEPS = [
  { key: 'pending', label: 'Driver assigned' },
  { key: 'picked_up', label: 'Picked up' },
  { key: 'in_transit', label: 'In transit' },
  { key: 'completed', label: 'Delivered' },
] as const

function stepIndex(status: LogisticsJob['status']) {
  if (status === 'cancelled' || status === 'rejected') return -1
  const index = STEPS.findIndex((step) => step.key === status)
  return index >= 0 ? index : 0
}

export function LogisticsTimeline({
  job,
}: {
  job: Pick<LogisticsJob, 'status' | 'assigned_clerk_name' | 'driver_name'>
}) {
  if (job.status === 'cancelled' || job.status === 'rejected') {
    return (
      <p className="text-sm text-muted">
        Tracking stopped because this request is {job.status}.
      </p>
    )
  }

  const current = stepIndex(job.status)
  const pendingLabel = logisticsHandlerName(job as LogisticsJob) ? 'Driver assigned' : 'Finding a driver'

  return (
    <ol className="grid gap-2 sm:grid-cols-4" aria-label="Delivery progress">
      {STEPS.map((step, index) => {
        const done = current > index || job.status === 'completed'
        const active = current === index && job.status !== 'completed'
        const label = index === 0 ? pendingLabel : step.label
        return (
          <li
            key={step.key}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${
              done
                ? 'border-boss-green/40 bg-boss-green/10'
                : active
                  ? 'border-boss-gold bg-boss-gold/10'
                  : 'border-border bg-background/40'
            }`}
            aria-current={active ? 'step' : undefined}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                done
                  ? 'bg-boss-green text-black'
                  : active
                    ? 'bg-boss-gold text-black'
                    : 'bg-muted/25 text-muted'
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}
            </span>
            <span className="min-w-0">
              <span className={`block text-xs font-semibold ${done || active ? 'text-foreground' : 'text-muted'}`}>
                {label}
              </span>
              <span className="block text-[11px] text-muted">
                {done ? 'Done' : active ? 'Now' : 'Next'}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
