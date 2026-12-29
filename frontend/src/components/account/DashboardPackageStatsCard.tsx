import { Link } from 'react-router-dom'
import { computeDashboardPackageStats } from '../../lib/dashboardStats'
import { useCustomerData } from '../../context/CustomerDataContext'
import { LoadErrorBanner } from '../ui/LoadErrorBanner'

const CARDS = [
  {
    key: 'received',
    label: 'Received',
    sub: 'At our Fort Lauderdale warehouse',
    image: '/Warehouse.png',
  },
  {
    key: 'transit',
    label: 'In transit',
    sub: 'En route to Jamaica',
    image: '/TransitPlane.png',
  },
  {
    key: 'customs',
    label: 'Customs',
    sub: 'Clearing Jamaican customs',
    image: '/CustomAgent.png',
  },
  {
    key: 'ready',
    label: 'Ready pickup / delivery',
    sub: 'Ready for pickup or delivery',
    image: '/DeliveryVan.png',
  },
] as const

export function DashboardPackageStatsCard() {
  const { dashboardStats, dashboardLoading, dashboardError, refreshAll } = useCustomerData()
  const stats = dashboardStats ?? computeDashboardPackageStats([])
  const loading = !dashboardStats && dashboardLoading
  const values: Record<(typeof CARDS)[number]['key'], number> = {
    received: stats.receivedFortLauderdale,
    transit: stats.inTransit,
    customs: stats.customs,
    ready: stats.readyPickupDelivery,
  }

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">Package overview</p>
        <Link to="/dashboard/packages" className="text-xs font-semibold text-boss-gold hover:underline">
          View all packages →
        </Link>
      </div>
      {dashboardError && (
        <LoadErrorBanner message={dashboardError} onRetry={() => void refreshAll()} />
      )}
      <div className="grid grid-cols-2 gap-3">
        {CARDS.map((card) => (
          <Link
            key={card.key}
            to="/dashboard/packages"
            className="relative overflow-hidden rounded-2xl border border-white/10 bg-card bg-cover bg-right p-4 shadow-lg shadow-black/30 transition-transform hover:-translate-y-0.5"
            style={{
              backgroundImage: `linear-gradient(100deg, rgba(6,8,14,0.94) 0%, rgba(6,8,14,0.78) 42%, rgba(6,8,14,0.28) 100%), url(${card.image})`,
            }}
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-boss-gold">{card.label}</p>
            <p className="mt-2 text-4xl font-black tabular-nums text-white">
              {loading ? '—' : values[card.key]}
            </p>
            <p className="mt-2 max-w-[12rem] text-xs text-white/75">{card.sub}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}
