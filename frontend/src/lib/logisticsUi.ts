import type { LogisticsJob } from '../types'

export interface InlineAddressFormValues {
  label: string
  recipient_name: string
  line1: string
  line2: string
  community: string
  parish: string
  contact_number: string
  delivery_notes: string
}

export const emptyInlineAddress = (): InlineAddressFormValues => ({
  label: '',
  recipient_name: '',
  line1: '',
  line2: '',
  community: '',
  parish: '',
  contact_number: '',
  delivery_notes: '',
})

export function isOpenLogisticsJob(job: LogisticsJob) {
  return job.status === 'pending' || job.status === 'picked_up' || job.status === 'in_transit'
}

export function isActiveLogisticsJob(job: LogisticsJob) {
  return isOpenLogisticsJob(job) || (job.status === 'completed' && !job.customer_receipt_confirmed_at)
}

export function logisticsHandlerName(job: LogisticsJob) {
  return job.assigned_clerk_name || job.driver_name || null
}

export function logisticsNextStep(job: LogisticsJob): string {
  if (job.status === 'pending' && !logisticsHandlerName(job)) {
    return 'We’re finding a driver. You’ll see their name and number here once assigned.'
  }
  if (job.status === 'pending') {
    return `${logisticsHandlerName(job)} is assigned and will collect the item from the pickup address.`
  }
  if (job.status === 'picked_up') {
    return 'The item is with the driver. Next, it goes out for delivery.'
  }
  if (job.status === 'in_transit') {
    return 'The driver is on the way to the drop-off address.'
  }
  if (job.status === 'completed' && !job.customer_receipt_confirmed_at) {
    return 'Delivery is marked complete. Confirm once you have the item.'
  }
  if (job.status === 'completed') {
    return 'This delivery is complete.'
  }
  if (job.status === 'cancelled') {
    return 'This request was cancelled.'
  }
  if (job.status === 'rejected') {
    return job.rejection_reason
      ? `This request was declined: ${job.rejection_reason}`
      : 'This request was declined. You can book another delivery.'
  }
  return job.status_label
}

export function clerkNextActionLabel(job: LogisticsJob): string | null {
  if (job.status === 'pending') return 'Mark picked up'
  if (job.status === 'picked_up') return 'Mark in transit'
  if (job.status === 'in_transit') return 'Mark delivered'
  return null
}

export function formatLogisticsWhen(iso?: string | null) {
  if (!iso) return '—'
  const trimmed = iso.trim()
  const hasZone = /[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)
  const date = new Date(hasZone ? trimmed : `${trimmed}Z`)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-JM', {
    timeZone: 'America/Jamaica',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
