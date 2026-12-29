import type { DeliveryJob, FeeRule } from '../api/deliveries'

export const DELIVERY_NOTES_LABEL = 'Delivery notes'

export const STATUS_FLOW = [
  'pending_dispatch',
  'assigned',
  'en_route_pickup',
  'picked_up',
  'in_progress',
  'en_route_dropoff',
  'delivered_pending_capture',
  'completed',
] as const

export interface StatusMeta {
  label: string
  next: string
  tone: 'gold' | 'green' | 'amber' | 'red' | 'muted'
  color: string
}

const STATUS_META: Record<string, StatusMeta> = {
  pending_payment: {
    label: 'Awaiting payment',
    next: 'Payment hold is still being confirmed.',
    tone: 'amber',
    color: '#f59e0b',
  },
  pending_dispatch: {
    label: 'Waiting for a driver',
    next: 'Dispatch will assign a driver, or a driver can claim this job.',
    tone: 'amber',
    color: '#f59e0b',
  },
  assigned: {
    label: 'Driver assigned',
    next: 'The driver will head to the pickup.',
    tone: 'gold',
    color: '#eab308',
  },
  en_route_pickup: {
    label: 'Heading to pickup',
    next: 'The driver is on the way to collect the package.',
    tone: 'gold',
    color: '#eab308',
  },
  picked_up: {
    label: 'Picked up',
    next: 'The package is with the driver and the trip to drop-off is starting.',
    tone: 'green',
    color: '#22c55e',
  },
  in_progress: {
    label: 'On the way',
    next: 'The driver is travelling to the drop-off.',
    tone: 'green',
    color: '#22c55e',
  },
  en_route_dropoff: {
    label: 'Out for delivery',
    next: 'Share the proof-of-delivery code when the driver arrives.',
    tone: 'green',
    color: '#22c55e',
  },
  delivered_pending_capture: {
    label: 'Delivered, payment pending',
    next: 'Delivery is done. Payment capture finishes the job.',
    tone: 'gold',
    color: '#eab308',
  },
  exception: {
    label: 'Needs attention',
    next: 'Dispatch is reviewing a problem on this job.',
    tone: 'red',
    color: '#f87171',
  },
  completed: {
    label: 'Completed',
    next: 'This delivery is finished.',
    tone: 'green',
    color: '#22c55e',
  },
  cancelled: {
    label: 'Cancelled',
    next: 'This delivery was cancelled.',
    tone: 'muted',
    color: '#9ca3af',
  },
}

export function statusMeta(status: string): StatusMeta {
  return (
    STATUS_META[status] ?? {
      label: status.replaceAll('_', ' '),
      next: 'Status will update as the delivery moves.',
      tone: 'muted',
      color: '#9ca3af',
    }
  )
}

export function vehicleLabel(tier: string) {
  if (tier === 'van_truck') return 'Van / truck'
  if (tier === 'bike') return 'Bike'
  if (tier === 'car') return 'Car'
  return tier.replaceAll('_', ' ')
}

export function speedLabel(speed: string) {
  if (speed === 'immediate') return 'Immediate'
  if (speed === 'same_day') return 'Same day'
  if (speed === 'scheduled') return 'Scheduled'
  return speed.replaceAll('_', ' ')
}

export function scopeLabel(scope: string) {
  if (scope === 'internal_only') return 'Internal drivers only'
  if (scope === 'internal_priority') return 'Internal drivers first'
  if (scope === 'open_pool') return 'Open to courier companies'
  return scope.replaceAll('_', ' ')
}

export function formatJmdFromCents(cents: number) {
  return `J$${(cents / 100).toLocaleString('en-JM', { maximumFractionDigits: 0 })}`
}

export function centsToJmdInput(cents: number) {
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
}

export function jmdInputToCents(value: string) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return null
  return Math.round(amount * 100)
}

export function bpsToMultiplierInput(bps: number) {
  return (bps / 10000).toFixed(2)
}

export function multiplierInputToBps(value: string) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return null
  return Math.round(amount * 10000)
}

export function bpsToPercentInput(bps: number) {
  return (bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)
}

export function percentInputToBps(value: string) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return null
  return Math.round(amount * 100)
}

export function isSlaBreached(job: DeliveryJob, now = Date.now()) {
  if (!job.estimated_delivery_end) return false
  if (['completed', 'cancelled'].includes(job.status)) return false
  return new Date(job.estimated_delivery_end).getTime() < now
}

export function isOutForDelivery(job: DeliveryJob) {
  return ['picked_up', 'in_progress', 'en_route_dropoff'].includes(job.status)
}

export function isOpenJob(job: DeliveryJob) {
  return !['completed', 'cancelled'].includes(job.status)
}

export function quoteFromRule(
  rule: Pick<
    FeeRule,
    | 'base_fee_cents'
    | 'per_km_cents'
    | 'bulky_surcharge_cents'
    | 'immediate_multiplier_bps'
    | 'same_day_multiplier_bps'
    | 'scheduled_multiplier_bps'
    | 'auth_buffer_cents'
  >,
  opts: { km: number; speed: string; bulky: boolean },
) {
  let cents = rule.base_fee_cents + Math.round(opts.km * rule.per_km_cents)
  if (opts.bulky) cents += rule.bulky_surcharge_cents
  const multiplier =
    opts.speed === 'immediate'
      ? rule.immediate_multiplier_bps
      : opts.speed === 'scheduled'
        ? rule.scheduled_multiplier_bps
        : rule.same_day_multiplier_bps
  cents = Math.round((cents * multiplier) / 10000)
  const buffer = opts.bulky ? rule.auth_buffer_cents : 0
  return { estimated_cents: cents, authorized_cents: cents + buffer }
}

export function formatKm(meters: number | null) {
  if (meters == null) return 'Distance pending'
  return `${(meters / 1000).toFixed(1)} km`
}

export function formatWhen(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-JM', { dateStyle: 'medium', timeStyle: 'short' })
}
