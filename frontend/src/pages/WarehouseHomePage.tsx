import {
  ArrowRight,
  Package,
  PackagePlus,
  Plane,
  Printer,
  RefreshCw,
  Shield,
  ShoppingBag,
  UserRound,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchShipments, fetchWarehousePackages, type ShipmentSummary } from '../api/staff'
import { getErrorMessage } from '../api/client'
import { KPI_ICON_TONES, type KpiTone } from '../components/admin/KpiCard'
import { Button } from '../components/ui/Button'
import { LoadErrorBanner } from '../components/ui/LoadErrorBanner'
import { StatusBadge } from '../components/warehouse/StatusBadge'
import { useWarehouseCounts } from '../context/WarehouseCountsContext'
import { formatAppDateTime } from '../lib/datetime'
import type { Package as PackageRecord } from '../types'

const QUEUES: {
  status: string
  label: string
  hint: string
  to: string
  icon: LucideIcon
  tone: KpiTone
}[] = [
  {
    status: 'received',
    label: 'Received',
    hint: 'Waiting to go in transit',
    to: '/warehouse/status?preset=received',
    icon: Package,
    tone: 'default',
  },
  {
    status: 'in_transit',
    label: 'In transit',
    hint: 'On the way to Jamaica',
    to: '/warehouse/status?preset=in-transit',
    icon: Plane,
    tone: 'default',
  },
  {
    status: 'customs',
    label: 'Customs',
    hint: 'Waiting on clearance',
    to: '/warehouse/status?preset=customs',
    icon: Shield,
    tone: 'gold',
  },
  {
    status: 'ready_for_pickup',
    label: 'Ready for pickup',
    hint: 'At the counter',
    to: '/warehouse/status?preset=ready',
    icon: ShoppingBag,
    tone: 'success',
  },
]

function formatWhen(iso: string | null | undefined) {
  return formatAppDateTime(iso, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: undefined,
  })
}

function formatDepartureDate(iso: string) {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString('en-JM', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatLbs(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return null
  const rounded = Math.round(value * 10) / 10
  const text =
    rounded === Math.trunc(rounded)
      ? rounded.toLocaleString('en-JM')
      : rounded.toLocaleString('en-JM', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return `${text} lbs`
}

function packageWeight(pkg: PackageRecord) {
  return formatLbs(pkg.billable_weight_lbs ?? pkg.actual_weight_lbs)
}

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-foreground/[0.06] ${className}`} />
}

function QueueCard({
  to,
  icon: Icon,
  label,
  hint,
  count,
  tone,
}: {
  to: string
  icon: LucideIcon
  label: string
  hint: string
  count: number | null
  tone: KpiTone
}) {
  return (
    <Link
      to={to}
      className="group rounded-2xl border border-border bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-boss-gold/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold sm:p-5"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold uppercase leading-tight tracking-wide text-muted">{label}</span>
        <span className={`rounded-xl p-2 ${KPI_ICON_TONES[tone]}`}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      </span>
      <span className="mt-3 block text-2xl font-black tabular-nums text-foreground sm:text-3xl">
        {count == null ? '—' : count.toLocaleString('en-JM')}
      </span>
      <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
        {hint}
        <ArrowRight
          className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:text-boss-gold"
          aria-hidden
        />
      </span>
    </Link>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right text-sm font-semibold text-foreground">{value}</dd>
    </div>
  )
}

export function WarehouseHomePage() {
  const { counts, refresh } = useWarehouseCounts()
  const [latestPackage, setLatestPackage] = useState<PackageRecord | null>(null)
  const [latestDeparture, setLatestDeparture] = useState<ShipmentSummary | null>(null)
  const [openDeparture, setOpenDeparture] = useState<ShipmentSummary | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(true)
  const [detailsError, setDetailsError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const loadDetails = useCallback(async () => {
    setDetailsLoading(true)
    setDetailsError(null)
    try {
      const [packagesResult, departedResult, openResult] = await Promise.all([
        fetchWarehousePackages({ limit: 1 }),
        fetchShipments({ status: 'departed', limit: 1 }),
        fetchShipments({ status: 'open', limit: 20 }),
      ])
      setLatestPackage(packagesResult.packages[0] ?? null)
      setLatestDeparture(departedResult.shipments[0] ?? null)
      const nextOpen = [...openResult.shipments].sort((a, b) =>
        a.departure_date.localeCompare(b.departure_date),
      )[0]
      setOpenDeparture(nextOpen ?? null)
    } catch (err) {
      setDetailsError(getErrorMessage(err))
    } finally {
      setDetailsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadDetails()
  }, [loadDetails, reloadKey])

  function refreshAll() {
    void refresh()
    setReloadKey((key) => key + 1)
  }

  const delivered = counts?.status_counts?.delivered
  const customerName = latestPackage?.customer?.full_name || latestPackage?.label_name || 'Unassigned'
  const customerId = latestPackage?.customer?.shipping_id || latestPackage?.label_boss_id
  const featuredDeparture = latestDeparture ?? openDeparture
  const showOpenAlongside =
    latestDeparture != null && openDeparture != null && openDeparture.id !== latestDeparture.id

  return (
    <div className="px-4 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-boss-gold">Warehouse</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Floor</h1>
          <p className="mt-1 text-sm text-muted">
            Status queues, the newest package received, and the latest departure.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold transition hover:border-boss-gold/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
            Refresh
          </button>
          <Link to="/warehouse/receive">
            <Button className="inline-flex items-center gap-2">
              <PackagePlus className="h-4 w-4" aria-hidden />
              Receive package
            </Button>
          </Link>
        </div>
      </header>

      {detailsError && (
        <LoadErrorBanner className="mt-6" message={detailsError} onRetry={refreshAll} />
      )}

      <section className="mt-8" aria-label="Package status queues">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Status queues</h2>
          {delivered != null && (
            <p className="text-xs tabular-nums text-muted">
              {delivered.toLocaleString('en-JM')} delivered
            </p>
          )}
        </div>
        {counts ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {QUEUES.map((queue) => (
              <QueueCard
                key={queue.status}
                to={queue.to}
                icon={queue.icon}
                label={queue.label}
                hint={queue.hint}
                count={counts.status_counts?.[queue.status] ?? 0}
                tone={queue.tone}
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Loading queues">
            {[0, 1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-32 rounded-2xl" />
            ))}
          </div>
        )}

        {counts && ((counts.unidentified_count ?? 0) > 0 || (counts.print_queue_pending ?? 0) > 0) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {counts.unidentified_count > 0 && (
              <Link
                to="/warehouse/unidentified"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-boss-gold/40"
              >
                <UserRound className="h-3.5 w-3.5 text-boss-gold" aria-hidden />
                {counts.unidentified_count.toLocaleString('en-JM')} unidentified
              </Link>
            )}
            {(counts.print_queue_pending ?? 0) > 0 && (
              <Link
                to="/warehouse/print-queue"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-boss-gold/40"
              >
                <Printer className="h-3.5 w-3.5 text-boss-gold" aria-hidden />
                {counts.print_queue_pending.toLocaleString('en-JM')} labels to print
              </Link>
            )}
          </div>
        )}
      </section>

      <section className="mt-6 grid gap-3 lg:grid-cols-2" aria-label="Latest activity">
        <article className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-foreground">Latest package received</h2>
              <p className="mt-0.5 text-sm text-muted">
                {counts
                  ? `${counts.packages_today.toLocaleString('en-JM')} received today`
                  : 'Most recent intake'}
              </p>
            </div>
            {latestPackage && <StatusBadge status={latestPackage.status} label={latestPackage.status_label} />}
          </div>

          {detailsLoading ? (
            <div className="mt-5 space-y-3">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-24" />
            </div>
          ) : latestPackage ? (
            <>
              <p className="mt-4 text-2xl font-black tracking-tight">{latestPackage.tracking_number}</p>
              <dl className="mt-2 divide-y divide-border">
                <DetailRow label="Customer" value={customerId ? `${customerName} · ${customerId}` : customerName} />
                <DetailRow label="Shipper" value={latestPackage.shipper_label || latestPackage.shipper || '—'} />
                <DetailRow label="Weight" value={packageWeight(latestPackage) ?? 'Not weighed'} />
                <DetailRow label="Received" value={formatWhen(latestPackage.received_at)} />
              </dl>
              <Link
                to={`/warehouse/status?scan=${encodeURIComponent(latestPackage.tracking_number)}`}
                className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-boss-gold hover:underline"
              >
                Open package
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </>
          ) : (
            <p className="mt-6 text-sm text-muted">No packages have been received yet.</p>
          )}
        </article>

        <article className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-foreground">
                {latestDeparture ? 'Latest departure' : 'Departure'}
              </h2>
              <p className="mt-0.5 text-sm text-muted">
                {counts?.open_shipments
                  ? `${counts.open_shipments.toLocaleString('en-JM')} open`
                  : 'Most recent shipment that left'}
              </p>
            </div>
            {featuredDeparture && (
              <span
                className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  featuredDeparture.status === 'departed'
                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                    : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                }`}
              >
                {featuredDeparture.status_label}
              </span>
            )}
          </div>

          {detailsLoading ? (
            <div className="mt-5 space-y-3">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-24" />
            </div>
          ) : featuredDeparture ? (
            <>
              <p className="mt-4 text-2xl font-black tracking-tight">{featuredDeparture.reference}</p>
              <dl className="mt-2 divide-y divide-border">
                <DetailRow label="Departure date" value={formatDepartureDate(featuredDeparture.departure_date)} />
                <DetailRow
                  label="Packages"
                  value={`${featuredDeparture.package_count.toLocaleString('en-JM')} · ${formatLbs(featuredDeparture.total_weight_lbs) ?? '0 lbs'}`}
                />
                <DetailRow
                  label={featuredDeparture.status === 'departed' ? 'Departed' : 'Status'}
                  value={
                    featuredDeparture.departed_at
                      ? formatWhen(featuredDeparture.departed_at)
                      : featuredDeparture.status_label
                  }
                />
              </dl>
              {showOpenAlongside && openDeparture && (
                <Link
                  to={`/warehouse/departures/${openDeparture.id}`}
                  className="mt-4 block rounded-xl border border-border px-3 py-2 text-sm transition hover:border-boss-gold/40"
                >
                  <span className="font-semibold text-foreground">Open departure {openDeparture.reference}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {formatDepartureDate(openDeparture.departure_date)} ·{' '}
                    {openDeparture.package_count.toLocaleString('en-JM')} packages
                  </span>
                </Link>
              )}
              <Link
                to={`/warehouse/departures/${featuredDeparture.id}`}
                className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-boss-gold hover:underline"
              >
                Open departure
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </>
          ) : (
            <div className="mt-6">
              <p className="text-sm text-muted">No departures yet.</p>
              <Link
                to="/warehouse/departures"
                className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-boss-gold hover:underline"
              >
                Create a departure
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          )}
        </article>
      </section>
    </div>
  )
}
