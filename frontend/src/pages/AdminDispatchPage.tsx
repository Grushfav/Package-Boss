import { AlertTriangle, Camera, MapPinned, PackageOpen, Search, Truck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { getErrorMessage } from '../api/client'
import {
  adjustAdminDelivery,
  assignAdminDelivery,
  bulkAdminDispatchScope,
  fetchAdminCourierOrgs,
  fetchAdminDeliveries,
  fetchAdminDeliveryMetrics,
  fetchAdminFees,
  fetchAdminFleet,
  fetchAdminInternalDrivers,
  fetchAdminKyc,
  fetchAdminPayouts,
  reviewAdminPhoto,
  setAdminDispatchScope,
  subscribeDispatchStream,
  type BearerProfile,
  type CourierOrg,
  type DeliveryJob,
  type FeeRule,
} from '../api/deliveries'
import { api } from '../api/client'
import { FleetPanel } from '../components/admin/dispatch/FleetPanel'
import { PricingPanel } from '../components/admin/dispatch/PricingPanel'
import { ConfirmDialog } from '../components/delivery/ConfirmDialog'
import { DeliveryTimeline } from '../components/delivery/DeliveryTimeline'
import { StatusBadge } from '../components/delivery/StatusBadge'
import { useFocusTrap } from '../components/delivery/useFocusTrap'
import { DeliveryMap } from '../components/maps/DeliveryMap'
import {
  DELIVERY_NOTES_LABEL,
  formatJmdFromCents,
  formatKm,
  formatWhen,
  isOpenJob,
  isOutForDelivery,
  isSlaBreached,
  scopeLabel,
  speedLabel,
  statusMeta,
  vehicleLabel,
} from '../lib/deliveryUi'

type Tab = 'operations' | 'pricing' | 'fleet'
type Kpi = 'open' | 'waiting' | 'sla' | 'photo' | 'out'

const KPI_META: Array<{ id: Kpi; label: string; icon: typeof Truck }> = [
  { id: 'open', label: 'Open', icon: PackageOpen },
  { id: 'waiting', label: 'Waiting', icon: Truck },
  { id: 'sla', label: 'SLA breached', icon: AlertTriangle },
  { id: 'photo', label: 'Photo review', icon: Camera },
  { id: 'out', label: 'Out for delivery', icon: MapPinned },
]

async function captureDelivery(id: string) {
  await api.post(`/admin/deliveries/${id}/capture`)
}

export function AdminDispatchPage() {
  const [tab, setTab] = useState<Tab>('operations')
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [fleet, setFleet] = useState<BearerProfile[]>([])
  const [orgs, setOrgs] = useState<CourierOrg[]>([])
  const [kyc, setKyc] = useState<BearerProfile[]>([])
  const [fees, setFees] = useState<FeeRule[]>([])
  const [internal, setInternal] = useState<BearerProfile[]>([])
  const [payouts, setPayouts] = useState<Array<Record<string, unknown>>>([])
  const [metrics, setMetrics] = useState({
    open_jobs: 0,
    pending_dispatch: 0,
    exceptions: 0,
    photo_review: 0,
    sla_alerts: 0,
    completed: 0,
  })
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [vehicleFilter, setVehicleFilter] = useState('')
  const [speedFilter, setSpeedFilter] = useState('')
  const [kpi, setKpi] = useState<Kpi | ''>('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [mobilePane, setMobilePane] = useState<'queue' | 'map'>('queue')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function refresh() {
    const [nextJobs, nextFleet, nextOrgs, nextKyc, nextFees, nextInternal, nextPayouts, nextMetrics] = await Promise.all([
      fetchAdminDeliveries(),
      fetchAdminFleet(),
      fetchAdminCourierOrgs(),
      fetchAdminKyc(),
      fetchAdminFees(),
      fetchAdminInternalDrivers(),
      fetchAdminPayouts(),
      fetchAdminDeliveryMetrics(),
    ])
    setJobs(nextJobs)
    setFleet(nextFleet)
    setOrgs(nextOrgs)
    setKyc(nextKyc)
    setFees(nextFees)
    setInternal(nextInternal)
    setPayouts(nextPayouts)
    setMetrics(nextMetrics)
  }

  useEffect(() => {
    void refresh()
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false))
    return subscribeDispatchStream(() => {
      void refresh().catch(() => {})
    })
  }, [])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return jobs.filter((job) => {
      if (kpi === 'open' && !isOpenJob(job)) return false
      if (kpi === 'waiting' && job.status !== 'pending_dispatch') return false
      if (kpi === 'sla' && !isSlaBreached(job)) return false
      if (kpi === 'photo' && !job.needs_photo_review) return false
      if (kpi === 'out' && !isOutForDelivery(job)) return false
      if (statusFilter && job.status !== statusFilter) return false
      if (vehicleFilter && job.recommended_vehicle !== vehicleFilter) return false
      if (speedFilter && job.delivery_speed !== speedFilter) return false
      if (!needle) return true
      return [job.reference, job.pickup_line, job.dropoff_line, job.driver?.first_name, job.status]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    })
  }, [jobs, kpi, query, statusFilter, vehicleFilter, speedFilter])

  const active = jobs.find((job) => job.id === activeId) ?? null
  const outCount = jobs.filter(isOutForDelivery).length

  const pins = useMemo(
    () =>
      visible.flatMap((job) => {
        const color = isSlaBreached(job) ? '#f87171' : statusMeta(job.status).color
        const selected = job.id === activeId
        return [
          {
            id: job.id,
            lat: job.pickup_lat,
            lng: job.pickup_lng,
            color,
            selected,
            label: `${job.reference} pickup`,
          },
        ]
      }),
    [visible, activeId],
  )

  const drivers = fleet.filter((driver) => driver.last_lat != null && driver.last_lng != null)

  return (
    <div className="space-y-5 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-boss-gold">Live operations</p>
          <h1 className="text-3xl font-black">Dispatch</h1>
          <p className="mt-1 text-sm text-muted">Assign drivers, watch SLA risk, and review proof of delivery.</p>
        </div>
        <div className="flex rounded-xl border border-border p-1" role="tablist" aria-label="Dispatch sections">
          {(
            [
              ['operations', 'Operations'],
              ['pricing', 'Pricing'],
              ['fleet', 'Fleet'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${tab === id ? 'bg-boss-gold text-black' : 'text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      {notice && <p className="rounded-xl bg-boss-green/10 px-3 py-2 text-sm text-boss-green">{notice}</p>}
      {loading && <p className="text-sm text-muted">Loading dispatch…</p>}

      {tab === 'pricing' && (
        <PricingPanel
          key={fees.map((rule) => `${rule.id}:${rule.base_fee_cents}:${rule.per_km_cents}`).join('|')}
          fees={fees}
          onSaved={refresh}
        />
      )}
      {tab === 'fleet' && (
        <FleetPanel orgs={orgs} kyc={kyc} drivers={internal} payouts={payouts} onChanged={refresh} />
      )}

      {tab === 'operations' && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {KPI_META.map((item) => {
              const value =
                item.id === 'open'
                  ? metrics.open_jobs
                  : item.id === 'waiting'
                    ? metrics.pending_dispatch
                    : item.id === 'sla'
                      ? metrics.sla_alerts
                      : item.id === 'photo'
                        ? metrics.photo_review
                        : outCount
              const urgent = (item.id === 'sla' || item.id === 'photo') && value > 0
              const Icon = item.icon
              const pressed = kpi === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => setKpi((current) => (current === item.id ? '' : item.id))}
                  className={`min-h-20 rounded-2xl border p-3 text-left ${
                    pressed
                      ? 'border-boss-gold bg-boss-gold/15'
                      : urgent
                        ? 'border-red-400/50 bg-red-500/10'
                        : 'border-border bg-card'
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    <Icon className={`h-4 w-4 ${urgent ? 'text-red-300' : 'text-boss-gold'}`} aria-hidden />
                    {item.label}
                  </span>
                  <span className={`mt-2 block text-2xl font-black ${urgent ? 'text-red-300' : ''}`}>{value}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-[12rem] flex-1">
              <span className="sr-only">Search jobs</span>
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search reference, address, or driver"
                className="min-h-11 w-full rounded-xl border border-border bg-card py-2 pl-9 pr-3 text-base"
              />
            </label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status" className="min-h-11 rounded-xl border border-border bg-card px-3 text-base">
              <option value="">All statuses</option>
              {['pending_dispatch', 'assigned', 'en_route_pickup', 'picked_up', 'in_progress', 'en_route_dropoff', 'delivered_pending_capture', 'exception', 'completed', 'cancelled'].map((status) => (
                <option key={status} value={status}>
                  {statusMeta(status).label}
                </option>
              ))}
            </select>
            <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} aria-label="Filter by vehicle" className="min-h-11 rounded-xl border border-border bg-card px-3 text-base">
              <option value="">All vehicles</option>
              <option value="bike">Bike</option>
              <option value="car">Car</option>
              <option value="van_truck">Van / truck</option>
            </select>
            <select value={speedFilter} onChange={(e) => setSpeedFilter(e.target.value)} aria-label="Filter by speed" className="min-h-11 rounded-xl border border-border bg-card px-3 text-base">
              <option value="">All speeds</option>
              <option value="immediate">Immediate</option>
              <option value="same_day">Same day</option>
              <option value="scheduled">Scheduled</option>
            </select>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm" onClick={() => void bulkAdminDispatchScope(selectedIds, 'internal_only').then(refresh)}>
                Internal drivers only
              </button>
              <button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm" onClick={() => void bulkAdminDispatchScope(selectedIds, 'open_pool').then(refresh)}>
                Open to courier companies
              </button>
            </div>
          )}

          <div className="flex gap-2 lg:hidden">
            <button type="button" onClick={() => setMobilePane('queue')} className={`min-h-11 flex-1 rounded-xl text-sm font-semibold ${mobilePane === 'queue' ? 'bg-boss-gold text-black' : 'border border-border'}`}>
              Queue
            </button>
            <button type="button" onClick={() => setMobilePane('map')} className={`min-h-11 flex-1 rounded-xl text-sm font-semibold ${mobilePane === 'map' ? 'bg-boss-gold text-black' : 'border border-border'}`}>
              Map
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
            <section className={`${mobilePane === 'map' ? 'hidden lg:block' : ''}`} aria-label="Job queue">
              {visible.length === 0 ? (
                <p className="rounded-2xl border border-border bg-card px-4 py-8 text-sm text-muted">No jobs match these filters.</p>
              ) : (
                <ul className="space-y-2">
                  {visible.map((job) => {
                    const breached = isSlaBreached(job)
                    return (
                      <li key={job.id}>
                        <div
                          className={`rounded-2xl border p-3 ${activeId === job.id ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              className="mt-1 h-5 w-5 accent-boss-gold"
                              checked={selectedIds.includes(job.id)}
                              aria-label={`Select ${job.reference}`}
                              onChange={(event) =>
                                setSelectedIds((prev) =>
                                  event.target.checked ? [...prev, job.id] : prev.filter((id) => id !== job.id),
                                )
                              }
                            />
                            <button
                              type="button"
                              className="min-h-11 flex-1 text-left"
                              onClick={() => setActiveId(job.id)}
                            >
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="font-black">{job.reference}</span>
                                <StatusBadge status={job.status} />
                                {breached && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-red-400/40 bg-red-500/15 px-2 py-1 text-xs font-semibold text-red-300">
                                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                                    SLA breached
                                  </span>
                                )}
                                {job.needs_photo_review && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-boss-gold/40 px-2 py-1 text-xs font-semibold text-boss-gold">
                                    <Camera className="h-3.5 w-3.5" aria-hidden />
                                    Photo review
                                  </span>
                                )}
                              </span>
                              <span className="mt-1 block text-sm text-muted">
                                {job.pickup_line} → {job.dropoff_line}
                              </span>
                              <span className="mt-1 block text-xs text-muted">
                                {vehicleLabel(job.recommended_vehicle)} · {speedLabel(job.delivery_speed)} · {formatJmdFromCents(job.estimated_amount_cents)}
                                {job.driver ? ` · ${job.driver.first_name}` : ' · Unassigned'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <section className={`${mobilePane === 'queue' ? 'hidden lg:block' : ''}`}>
              <DeliveryMap
                className="h-[28rem]"
                pins={[
                  ...pins,
                  ...drivers.map((driver) => ({
                    lat: driver.last_lat!,
                    lng: driver.last_lng!,
                    color: '#22c55e',
                    label: driver.display_name,
                  })),
                ]}
                onPinSelect={(id) => setActiveId(id)}
              />
              <p className="mt-2 text-xs text-muted">Gold and green pins are jobs. Green driver pins show the last known location. Red means the SLA is breached.</p>
            </section>
          </div>
        </>
      )}

      {active && (
        <JobDrawer
          key={active.id}
          job={active}
          fleet={fleet}
          onClose={() => setActiveId(null)}
          onChanged={async (message) => {
            await refresh()
            setNotice(message)
          }}
          onError={setError}
        />
      )}
    </div>
  )
}

function JobDrawer({
  job,
  fleet,
  onClose,
  onChanged,
  onError,
}: {
  job: DeliveryJob
  fleet: BearerProfile[]
  onClose: () => void
  onChanged: (message: string) => Promise<void>
  onError: (message: string) => void
}) {
  const ref = useFocusTrap(true, onClose)
  const [bearerId, setBearerId] = useState(job.assigned_bearer_id ?? '')
  const [scope, setScope] = useState(job.dispatch_scope)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<null | { title: string; body: string; run: () => Promise<void>; danger?: boolean }>(null)

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true)
    try {
      await action()
      await onChanged(message)
      setConfirm(null)
    } catch (err) {
      onError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
      <button type="button" className="hidden flex-1 lg:block" aria-label="Close job details" onClick={onClose} />
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-drawer-title"
        className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-border bg-background p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{job.reference}</p>
            <h2 id="job-drawer-title" className="text-2xl font-black">
              Job details
            </h2>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-border px-3 text-sm">
            Close
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <StatusBadge status={job.status} />
          {isSlaBreached(job) && (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-400/40 bg-red-500/15 px-2 py-1 text-xs font-semibold text-red-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              SLA breached
            </span>
          )}
        </div>

        <section className="mt-4 rounded-2xl border border-border bg-card p-4 text-sm">
          <h3 className="font-bold">Route</h3>
          <p className="mt-2">{job.pickup_label}</p>
          <p className="text-muted">{job.pickup_line}</p>
          <p className="mt-2">{job.dropoff_label}</p>
          <p className="text-muted">{job.dropoff_line}</p>
          <p className="mt-2 text-muted">
            {formatKm(job.distance_meters)} · {vehicleLabel(job.recommended_vehicle)} · {speedLabel(job.delivery_speed)}
          </p>
          {(job.pickup_notes || job.dropoff_notes) && (
            <p className="mt-2">
              <span className="font-semibold">{DELIVERY_NOTES_LABEL}: </span>
              {job.pickup_notes || job.dropoff_notes}
            </p>
          )}
        </section>

        <section className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm">
          <h3 className="font-bold">Driver</h3>
          {job.driver ? (
            <p className="mt-2">
              {job.driver.first_name}
              {job.driver.org_name ? ` · ${job.driver.org_name}` : ''}
              {job.driver.plate_number ? ` · ${job.driver.plate_number}` : ''}
              {job.driver.phone_masked ? ` · ${job.driver.phone_masked}` : ''}
            </p>
          ) : (
            <p className="mt-2 text-muted">No driver assigned.</p>
          )}
        </section>

        <section className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm">
          <h3 className="font-bold">Fee</h3>
          <dl className="mt-2 space-y-1">
            <div className="flex justify-between"><dt className="text-muted">Estimate</dt><dd>{formatJmdFromCents(job.estimated_amount_cents)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Card hold</dt><dd>{formatJmdFromCents(job.authorized_amount_cents)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Final</dt><dd>{job.final_amount_cents != null ? formatJmdFromCents(job.final_amount_cents) : '—'}</dd></div>
          </dl>
          {job.admin_adjustment_reason && <p className="mt-2 text-muted">Adjustment: {job.admin_adjustment_reason}</p>}
        </section>

        <section className="mt-3 rounded-2xl border border-border bg-card p-4">
          <h3 className="font-bold">Timeline</h3>
          <p className="mt-1 text-xs text-muted">Booked {formatWhen(job.created_at)} · Due {formatWhen(job.estimated_delivery_end)}</p>
          <div className="mt-3">
            <DeliveryTimeline status={job.status} />
          </div>
        </section>

        {job.needs_photo_review && (
          <section className="mt-3 rounded-2xl border border-boss-gold/40 bg-card p-4">
            <h3 className="font-bold">Proof of delivery photo</h3>
            {job.package_photo_url ? (
              <img src={job.package_photo_url} alt={`Package photo for ${job.reference}`} className="mt-3 max-h-56 w-full rounded-xl object-cover" />
            ) : (
              <p className="mt-2 text-sm text-muted">A photo is waiting for review. The image is not available in this view.</p>
            )}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="min-h-11 flex-1 rounded-xl bg-boss-gold text-sm font-bold text-black"
                onClick={() => void run(() => reviewAdminPhoto(job.id, true).then(() => undefined), 'Photo approved.')}
              >
                Approve photo
              </button>
              <button
                type="button"
                className="min-h-11 flex-1 rounded-xl border border-border text-sm"
                onClick={() =>
                  setConfirm({
                    title: 'Reject this photo?',
                    body: 'The job will stay flagged for follow-up.',
                    danger: true,
                    run: () => reviewAdminPhoto(job.id, false).then(() => undefined),
                  })
                }
              >
                Reject photo
              </button>
            </div>
          </section>
        )}

        <section className="mt-3 space-y-3 rounded-2xl border border-border bg-card p-4">
          <h3 className="font-bold">Dispatch actions</h3>
          <label className="block text-sm">
            Assign driver
            <select value={bearerId} onChange={(e) => setBearerId(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base">
              <option value="">Choose a driver</option>
              {fleet.filter((driver) => driver.status === 'active').map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.display_name} · {vehicleLabel(driver.vehicle_type)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!bearerId || busy}
            className="min-h-11 w-full rounded-xl bg-boss-gold text-sm font-bold text-black disabled:opacity-50"
            onClick={() =>
              setConfirm({
                title: job.assigned_bearer_id ? 'Reassign this job?' : 'Assign this job?',
                body: 'The selected driver will be responsible for pickup and drop-off.',
                run: () => assignAdminDelivery(job.id, bearerId).then(() => undefined),
              })
            }
          >
            {job.assigned_bearer_id ? 'Reassign driver' : 'Assign driver'}
          </button>
          <label className="block text-sm">
            Who can take this job
            <select value={scope} onChange={(e) => setScope(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base">
              <option value="internal_only">{scopeLabel('internal_only')}</option>
              <option value="internal_priority">{scopeLabel('internal_priority')}</option>
              <option value="open_pool">{scopeLabel('open_pool')}</option>
            </select>
          </label>
          <button
            type="button"
            className="min-h-11 w-full rounded-xl border border-border text-sm font-semibold"
            onClick={() => void run(() => setAdminDispatchScope(job.id, scope).then(() => undefined), 'Dispatch scope updated.')}
          >
            Update scope
          </button>
          {job.status === 'delivered_pending_capture' && (
            <button
              type="button"
              className="min-h-11 w-full rounded-xl border border-boss-gold px-3 text-sm font-semibold text-boss-gold"
              onClick={() =>
                setConfirm({
                  title: 'Capture payment for this delivery?',
                  body: 'This completes the delivered job and captures the card hold.',
                  run: () => captureDelivery(job.id),
                })
              }
            >
              Capture payment
            </button>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">
              Adjust fare (J$)
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" />
            </label>
            <label className="text-sm">
              Reason
              <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" />
            </label>
          </div>
          <button
            type="button"
            className="min-h-11 w-full rounded-xl border border-border text-sm"
            onClick={() => {
              const cents = Math.round(Number(amount) * 100)
              if (!Number.isFinite(cents) || !reason.trim()) {
                onError('Enter a fare in J$ and a reason.')
                return
              }
              void run(() => adjustAdminDelivery(job.id, cents, reason.trim()).then(() => undefined), 'Fare adjusted.')
            }}
          >
            Save fare adjustment
          </button>
        </section>
      </aside>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ''}
        body={confirm?.body ?? ''}
        confirmLabel="Confirm"
        danger={confirm?.danger}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void run(confirm.run, 'Job updated.')
        }}
      />
    </div>
  )
}
