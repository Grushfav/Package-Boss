import { STATUS_FLOW, statusMeta } from '../../lib/deliveryUi'
import { StatusBadge } from './StatusBadge'

export function DeliveryTimeline({ status }: { status: string }) {
  const current = STATUS_FLOW.indexOf(status as (typeof STATUS_FLOW)[number])
  const meta = statusMeta(status)

  return (
    <div>
      <p className="text-sm text-muted">
        <span className="font-semibold text-foreground">What happens next: </span>
        {meta.next}
      </p>
      <ol className="mt-4 space-y-0">
        {STATUS_FLOW.map((step, index) => {
          const done = current >= 0 && index < current
          const active = step === status
          const stepMeta = statusMeta(step)
          return (
            <li key={step} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span
                  className={`mt-1 h-3 w-3 rounded-full ${
                    active ? 'bg-boss-gold' : done ? 'bg-boss-green' : 'bg-border'
                  }`}
                  aria-hidden
                />
                {index < STATUS_FLOW.length - 1 && (
                  <span className={`w-px flex-1 ${done ? 'bg-boss-green/60' : 'bg-border'}`} />
                )}
              </div>
              <div className={`pb-4 ${active ? 'text-foreground' : 'text-muted'}`}>
                <p className={`text-sm ${active ? 'font-bold' : ''}`}>{stepMeta.label}</p>
                {active && <StatusBadge status={status} className="mt-1" />}
              </div>
            </li>
          )
        })}
      </ol>
      {status === 'exception' || status === 'cancelled' ? (
        <div className="mt-2">
          <StatusBadge status={status} />
        </div>
      ) : null}
    </div>
  )
}
