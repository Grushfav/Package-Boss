import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Navigation,
  PackageCheck,
  Truck,
  XCircle,
} from 'lucide-react'
import { statusMeta } from '../../lib/deliveryUi'

const ICONS = {
  pending_dispatch: Clock3,
  assigned: Truck,
  en_route_pickup: Navigation,
  picked_up: PackageCheck,
  in_progress: Navigation,
  en_route_dropoff: Truck,
  delivered_pending_capture: PackageCheck,
  exception: AlertTriangle,
  completed: CheckCircle2,
  cancelled: XCircle,
  pending_payment: CircleDashed,
} as const

const TONE = {
  gold: 'border-boss-gold/40 bg-boss-gold/15 text-boss-gold',
  green: 'border-boss-green/40 bg-boss-green/15 text-boss-green',
  amber: 'border-amber-400/40 bg-amber-400/15 text-amber-200',
  red: 'border-red-400/40 bg-red-500/15 text-red-300',
  muted: 'border-border bg-card text-muted',
} as const

export function StatusBadge({ status, className = '' }: { status: string; className?: string }) {
  const meta = statusMeta(status)
  const Icon = ICONS[status as keyof typeof ICONS] ?? CircleDashed
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE[meta.tone]} ${className}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {meta.label}
    </span>
  )
}
