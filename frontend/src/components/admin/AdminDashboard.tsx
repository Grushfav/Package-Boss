import {
  ArrowRight,
  BarChart3,
  CircleDollarSign,
  CreditCard,
  FileText,
  Megaphone,
  PackageCheck,
  Search,
  Truck,
  UserCog,
  UserPlus,
  Warehouse,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { fetchAdminOverview, fetchDimeAdminSummary, type DimeAdminSummary } from '../../api/admin'
import { getErrorMessage } from '../../api/client'
import { fetchWarehouseSummary, type WarehouseSummary } from '../../api/staff'
import { useAuth } from '../../context/AuthContext'
import { buildAdminAttentionItems } from '../../lib/adminDashboard'
import { formatJmd } from '../../lib/money'
import type { AdminOverview } from '../../types'
import { LoadErrorBanner } from '../ui/LoadErrorBanner'
import { KpiCard } from './KpiCard'

function DashboardSkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-label="Loading dashboard">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="h-28 rounded-2xl border border-border bg-card/60" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1.9fr]">
        <div className="h-72 rounded-2xl border border-border bg-card/60" />
        <div className="h-72 rounded-2xl border border-border bg-card/60" />
      </div>
    </div>
  )
}

function ToolLink({
  to,
  icon: Icon,
  title,
  description,
  accent = 'default',
}: {
  to: string
  icon: LucideIcon
  title: string
  description: string
  accent?: 'default' | 'gold' | 'green'
}) {
  const iconTone =
    accent === 'gold'
      ? 'bg-boss-gold/15 text-boss-gold'
      : accent === 'green'
        ? 'bg-boss-green/15 text-boss-green'
        : 'bg-foreground/[0.06] text-foreground'

  return (
    <Link
      to={to}
      className="group flex min-h-24 items-center gap-4 rounded-2xl border border-border bg-card p-4 transition hover:-translate-y-0.5 hover:border-boss-gold/35 hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
    >
      <span className={`rounded-xl p-3 ${iconTone}`}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold text-foreground">{title}</span>
        <span className="mt-0.5 block text-sm leading-snug text-muted">{description}</span>
      </span>
      <ArrowRight
        className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-boss-gold"
        aria-hidden
      />
    </Link>
  )
}

export function AdminDashboard() {
  const { user } = useAuth()
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [dimeSummary, setDimeSummary] = useState<DimeAdminSummary | null>(null)
  const [warehouse, setWarehouse] = useState<WarehouseSummary | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoadError('')
    Promise.all([
      fetchAdminOverview(),
      fetchWarehouseSummary(),
      fetchDimeAdminSummary().catch(() => null),
    ])
      .then(([nextOverview, nextWarehouse, nextDime]) => {
        if (!cancelled) {
          setOverview(nextOverview)
          setWarehouse(nextWarehouse)
          setDimeSummary(nextDime)
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(getErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const attentionItems =
    overview && warehouse ? buildAdminAttentionItems(warehouse, overview) : []
  const loading = !overview || !warehouse

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:py-8" aria-busy={loading}>
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-boss-gold">
            Admin workspace
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">
            Good to see you, {user?.first_name}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Here is what needs attention across Package Boss today.
          </p>
        </div>
        <Link
          to="/warehouse/customers"
          className="inline-flex items-center gap-2 rounded-xl bg-boss-gold px-4 py-2.5 text-sm font-bold text-black transition hover:bg-yellow-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
        >
          <Search className="h-4 w-4" aria-hidden />
          Customer directory
        </Link>
      </header>

      {loadError && (
        <LoadErrorBanner
          className="mb-6"
          message={loadError}
          onRetry={() => setReloadKey((key) => key + 1)}
        />
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          <section aria-labelledby="today-heading">
            <h2 id="today-heading" className="sr-only">
              Today's overview
            </h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                icon={PackageCheck}
                label="Received today"
                value={overview.packages_today}
                detail={`${overview.packages_7d.toLocaleString()} in the last 7 days`}
                tone="success"
              />
              <KpiCard
                icon={CircleDollarSign}
                label="30-day revenue"
                value={formatJmd(overview.revenue_30d_jmd)}
                detail="Package charges recorded"
                tone="gold"
              />
              <KpiCard
                icon={Truck}
                label="Active deliveries"
                value={overview.delivery_requests_active}
                detail="Requests currently in progress"
              />
              <KpiCard
                icon={UserPlus}
                label="New customers"
                value={overview.customers_today}
                detail={`${overview.customers_7d.toLocaleString()} this week · ${overview.customers_total.toLocaleString()} total`}
              />
            </div>
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(280px,0.9fr)_minmax(0,2.1fr)]">
            <section
              aria-labelledby="attention-heading"
              className="rounded-2xl border border-border bg-card p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                    Action queue
                  </p>
                  <h2 id="attention-heading" className="mt-1 text-lg font-black">
                    Needs attention
                  </h2>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                    attentionItems.length === 0
                      ? 'bg-boss-green/15 text-boss-green'
                      : 'bg-boss-gold/15 text-boss-gold'
                  }`}
                >
                  {attentionItems.length === 0 ? 'All clear' : `${attentionItems.length} queues`}
                </span>
              </div>

              {attentionItems.length === 0 ? (
                <div className="mt-6 rounded-xl border border-boss-green/20 bg-boss-green/[0.06] p-5 text-center">
                  <PackageCheck className="mx-auto h-7 w-7 text-boss-green" aria-hidden />
                  <p className="mt-2 font-bold">Warehouse queues are clear</p>
                  <p className="mt-1 text-sm text-muted">No immediate follow-up is needed.</p>
                </div>
              ) : (
                <ul className="mt-4 space-y-2">
                  {attentionItems.map((item) => (
                    <li key={item.id}>
                      <Link
                        to={item.to}
                        className="group flex items-center gap-3 rounded-xl border border-border bg-background/35 px-3 py-3 transition hover:border-boss-gold/35 hover:bg-background/70"
                      >
                        <span
                          className={`flex h-8 min-w-8 items-center justify-center rounded-lg text-sm font-black tabular-nums ${
                            item.urgent
                              ? 'bg-amber-500 text-black'
                              : 'bg-boss-gold/15 text-boss-gold'
                          }`}
                        >
                          {item.count}
                        </span>
                        <span className="flex-1 text-sm font-semibold">{item.label}</span>
                        <ArrowRight
                          className="h-4 w-4 text-muted transition-transform group-hover:translate-x-1 group-hover:text-boss-gold"
                          aria-hidden
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="tools-heading">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                Shortcuts
              </p>
              <h2 id="tools-heading" className="mb-3 mt-1 text-lg font-black">
                Daily operations
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <ToolLink
                  to="/warehouse"
                  icon={Warehouse}
                  title="Warehouse floor"
                  description="Receive, print labels, and update package status."
                  accent="gold"
                />
                <ToolLink
                  to="/warehouse/customers"
                  icon={Search}
                  title="Customer directory"
                  description="Find customers by name, email, phone, or BOSS ID."
                  accent="gold"
                />
                <ToolLink
                  to="/admin/dispatch"
                  icon={Truck}
                  title="Local delivery"
                  description="Assign drivers, watch SLA risk, and review delivery photos."
                  accent="green"
                />
                <ToolLink
                  to="/admin/operations"
                  icon={BarChart3}
                  title="Metrics"
                  description="Review volume, revenue, trends, and activity."
                  accent="green"
                />
              </div>

              <p className="mb-3 mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                Management
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <ToolLink
                  to="/admin/invoices"
                  icon={FileText}
                  title="Invoices"
                  description="Payments and accounting records."
                />
                <ToolLink
                  to="/admin/payments"
                  icon={CreditCard}
                  title="Dime Pay"
                  description={`${dimeSummary?.open_attempts ?? 0} open · ${dimeSummary?.paid_today ?? 0} paid today · ${dimeSummary?.failed_today ?? 0} failed today`}
                />
                <ToolLink
                  to="/admin/announcements"
                  icon={Megaphone}
                  title="Announcements"
                  description="Banners and customer broadcasts."
                />
                <ToolLink
                  to="/admin/clerks"
                  icon={UserCog}
                  title="Clerks"
                  description={`${overview.active_clerks} active staff account${overview.active_clerks === 1 ? '' : 's'}.`}
                />
              </div>
            </section>
          </div>
        </>
      )}
    </main>
  )
}
