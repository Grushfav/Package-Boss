import {
  Ban,
  CheckCircle2,
  CircleDot,
  PackageCheck,
  Search,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react'
import type { LogisticsJob } from '../../types'
import { logisticsHandlerName } from '../../lib/logisticsUi'

type Tone = 'amber' | 'sky' | 'violet' | 'green' | 'red' | 'muted'

const TONE_CLASS: Record<Tone, string> = {
  amber: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  sky: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
  violet: 'bg-violet-500/15 text-violet-800 dark:text-violet-300',
  green: 'bg-boss-green/15 text-emerald-800 dark:text-boss-green',
  red: 'bg-red-500/15 text-red-700 dark:text-red-300',
  muted: 'bg-muted/20 text-muted',
}

function badgeMeta(job: Pick<LogisticsJob, 'status' | 'status_label' | 'assigned_clerk_name' | 'driver_name' | 'customer_receipt_confirmed_at'>) {
  const handler = logisticsHandlerName(job as LogisticsJob)
  if (job.status === 'pending' && handler) {
    return { tone: 'sky' as const, icon: UserCheck, label: job.status_label || 'Driver assigned' }
  }
  if (job.status === 'pending') {
    return { tone: 'amber' as const, icon: Search, label: job.status_label || 'Searching for driver' }
  }
  if (job.status === 'picked_up') {
    return { tone: 'sky' as const, icon: PackageCheck, label: job.status_label || 'Picked up' }
  }
  if (job.status === 'in_transit') {
    return { tone: 'violet' as const, icon: Truck, label: job.status_label || 'In transit' }
  }
  if (job.status === 'completed' && !job.customer_receipt_confirmed_at) {
    return { tone: 'green' as const, icon: CircleDot, label: job.status_label || 'Delivered — confirm receipt' }
  }
  if (job.status === 'completed') {
    return { tone: 'green' as const, icon: CheckCircle2, label: job.status_label || 'Delivered' }
  }
  if (job.status === 'rejected') {
    return { tone: 'red' as const, icon: XCircle, label: job.status_label || 'Rejected' }
  }
  if (job.status === 'cancelled') {
    return { tone: 'muted' as const, icon: Ban, label: job.status_label || 'Cancelled' }
  }
  return { tone: 'muted' as const, icon: CircleDot, label: job.status_label }
}

export function LogisticsStatusBadge({
  job,
}: {
  job: Pick<LogisticsJob, 'status' | 'status_label' | 'assigned_clerk_name' | 'driver_name' | 'customer_receipt_confirmed_at'>
}) {
  const { tone, icon: Icon, label } = badgeMeta(job)
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${TONE_CLASS[tone]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </span>
  )
}
