import { useEffect, useState } from 'react'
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
  inviteInternalDriver,
  reviewAdminCourierOrg,
  reviewAdminKyc,
  reviewAdminPhoto,
  setAdminDispatchScope,
  settleAdminPayout,
  subscribeDispatchStream,
  updateAdminFee,
  type BearerProfile,
  type CourierOrg,
  type DeliveryJob,
  type FeeRule,
} from '../api/deliveries'
import { DeliveryMap } from '../components/maps/DeliveryMap'

export function AdminDispatchPage() {
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [fleet, setFleet] = useState<BearerProfile[]>([])
  const [orgs, setOrgs] = useState<CourierOrg[]>([])
  const [kyc, setKyc] = useState<BearerProfile[]>([])
  const [fees, setFees] = useState<FeeRule[]>([])
  const [internal, setInternal] = useState<BearerProfile[]>([])
  const [payouts, setPayouts] = useState<Array<Record<string, unknown>>>([])
  const [metrics, setMetrics] = useState({ open_jobs: 0, pending_dispatch: 0, exceptions: 0, photo_review: 0, sla_alerts: 0, completed: 0 })
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [vehicleFilter, setVehicleFilter] = useState('')
  const [speedFilter, setSpeedFilter] = useState('')
  const [reviewOnly, setReviewOnly] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState('')
  const [driverInvite, setDriverInvite] = useState({ name: '', email: '', phone: '', employee_id: '' })

  async function refresh() {
    const [nextJobs, nextFleet, nextOrgs, nextKyc, nextFees, nextInternal, nextPayouts, nextMetrics] = await Promise.all([
      fetchAdminDeliveries({
        ...(query ? { q: query } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(vehicleFilter ? { vehicle: vehicleFilter } : {}),
        ...(speedFilter ? { speed: speedFilter } : {}),
        ...(reviewOnly ? { review: '1' } : {}),
      }),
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
    void refresh().catch((err) => setError(getErrorMessage(err)))
    return subscribeDispatchStream(() => {
      void refresh().catch(() => {})
    })
  }, [])

  return (
    <div className="space-y-6 px-4 py-6">
      <div>
        <h1 className="text-2xl font-black">Dispatch control</h1>
        <p className="text-sm text-muted">
          {metrics.open_jobs} open · {metrics.pending_dispatch} waiting · {metrics.sla_alerts} SLA · {metrics.photo_review} photo review
        </p>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}

      <section className="grid gap-3 sm:grid-cols-3">
        {fees.map((rule) => (
          <form
            key={rule.id}
            className="rounded-2xl border border-border bg-card p-4 text-sm"
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              void updateAdminFee(rule.vehicle_tier, {
                base_fee_cents: Number(form.get('base_fee_cents')),
                per_km_cents: Number(form.get('per_km_cents')),
                bulky_surcharge_cents: Number(form.get('bulky_surcharge_cents')),
                immediate_multiplier_bps: Number(form.get('immediate_multiplier_bps')),
                auth_buffer_cents: Number(form.get('auth_buffer_cents')),
              })
                .then(refresh)
                .catch((err) => setError(getErrorMessage(err)))
            }}
          >
            <p className="font-bold capitalize">{rule.vehicle_tier.replace('_', '/')}</p>
            <label className="mt-2 block">
              Base cents
              <input name="base_fee_cents" defaultValue={rule.base_fee_cents} className="mt-1 w-full rounded border border-border bg-background px-2 py-1" />
            </label>
            <label className="mt-2 block">
              Per km cents
              <input name="per_km_cents" defaultValue={rule.per_km_cents} className="mt-1 w-full rounded border border-border bg-background px-2 py-1" />
            </label>
            <label className="mt-2 block">
              Bulky cents
              <input name="bulky_surcharge_cents" defaultValue={rule.bulky_surcharge_cents} className="mt-1 w-full rounded border border-border bg-background px-2 py-1" />
            </label>
            <label className="mt-2 block">
              Immediate multiplier bps
              <input name="immediate_multiplier_bps" defaultValue={rule.immediate_multiplier_bps} className="mt-1 w-full rounded border border-border bg-background px-2 py-1" />
            </label>
            <label className="mt-2 block">
              Auth buffer cents
              <input name="auth_buffer_cents" defaultValue={rule.auth_buffer_cents} className="mt-1 w-full rounded border border-border bg-background px-2 py-1" />
            </label>
            <button type="submit" className="mt-3 rounded-lg bg-boss-gold px-3 py-1 text-xs font-bold text-black">
              Save fees
            </button>
          </form>
        ))}
      </section>

      <DeliveryMap
        className="h-80"
        pins={[
          ...jobs.map((job) => ({ lat: job.pickup_lat, lng: job.pickup_lng })),
          ...fleet
            .filter((bearer) => bearer.last_lat != null && bearer.last_lng != null)
            .map((bearer) => ({ lat: bearer.last_lat!, lng: bearer.last_lng!, color: '#22c55e' })),
        ]}
      />

      <div className="flex flex-wrap gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search jobs" className="rounded-lg border border-border bg-card px-3 py-2 text-sm" />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <option value="">All statuses</option>
          {['pending_dispatch', 'assigned', 'en_route_pickup', 'picked_up', 'in_progress', 'en_route_dropoff', 'delivered_pending_capture', 'exception', 'completed', 'cancelled'].map((status) => (
            <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>
          ))}
        </select>
        <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <option value="">All vehicles</option>
          <option value="bike">Bike</option>
          <option value="car">Car</option>
          <option value="van_truck">Van/Truck</option>
        </select>
        <select value={speedFilter} onChange={(e) => setSpeedFilter(e.target.value)} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <option value="">All speeds</option>
          <option value="immediate">Immediate</option>
          <option value="same_day">Same day</option>
          <option value="scheduled">Scheduled</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
          Photo review
        </label>
        <button type="button" onClick={() => void refresh()} className="rounded-lg border border-border px-3 text-sm">
          Filter
        </button>
        <button
          type="button"
          onClick={() => void bulkAdminDispatchScope(selected, 'internal_only').then(refresh)}
          className="rounded-lg border border-border px-3 text-sm"
        >
          Internal only
        </button>
        <button
          type="button"
          onClick={() => void bulkAdminDispatchScope(selected, 'open_pool').then(refresh)}
          className="rounded-lg border border-border px-3 text-sm"
        >
          Open pool
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-card text-xs uppercase text-muted">
            <tr>
              <th className="px-3 py-2">Job</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Scope</th>
              <th className="px-3 py-2">Assign</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id} className="border-t border-border">
                <td className="px-3 py-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selected.includes(job.id)}
                      onChange={(event) =>
                        setSelected((prev) => (event.target.checked ? [...prev, job.id] : prev.filter((id) => id !== job.id)))
                      }
                    />
                    {job.reference}
                  </label>
                  <p className="text-xs text-muted">{job.pickup_line}</p>
                </td>
                <td className="px-3 py-2">{job.status.replaceAll('_', ' ')}</td>
                <td className="px-3 py-2">
                  <select
                    value={job.dispatch_scope}
                    onChange={(event) => void setAdminDispatchScope(job.id, event.target.value).then(refresh)}
                    className="rounded border border-border bg-background px-2 py-1"
                  >
                    <option value="internal_only">Internal only</option>
                    <option value="internal_priority">Internal priority</option>
                    <option value="open_pool">Open pool</option>
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select
                    defaultValue=""
                    onChange={(event) => {
                      if (!event.target.value) return
                      void assignAdminDelivery(job.id, event.target.value).then(refresh)
                    }}
                    className="rounded border border-border bg-background px-2 py-1"
                  >
                    <option value="">Assign</option>
                    {fleet
                      .filter((bearer) => bearer.status === 'active')
                      .map((bearer) => (
                        <option key={bearer.id} value={bearer.id}>
                          {bearer.display_name}
                        </option>
                      ))}
                  </select>
                  {job.needs_photo_review && (
                    <button type="button" className="ml-2 text-xs text-boss-gold" onClick={() => void reviewAdminPhoto(job.id, true).then(refresh)}>
                      Approve photo
                    </button>
                  )}
                  <div className="mt-2 flex gap-1">
                    <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Cents" className="w-20 rounded border border-border bg-background px-1" />
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" className="w-28 rounded border border-border bg-background px-1" />
                    <button
                      type="button"
                      className="text-xs text-boss-gold"
                      onClick={() => void adjustAdminDelivery(job.id, Number(amount), reason).then(refresh)}
                    >
                      Adjust
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">KYB queue</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {orgs.map((org) => (
              <li key={org.id} className="rounded-lg border border-border p-2">
                <p>
                  {org.business_name} · {org.status}
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="text-boss-gold" onClick={() => void reviewAdminCourierOrg(org.id, 'approve').then(refresh)}>
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void reviewAdminCourierOrg(org.id, 'reject', reason || 'Incomplete documents').then(refresh)}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => void reviewAdminCourierOrg(org.id, 'suspend', reason || 'Suspended').then(refresh)}
                  >
                    Suspend
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">KYC queue</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {kyc.map((bearer) => (
              <li key={bearer.id} className="flex items-center justify-between">
                <span>
                  {bearer.display_name}
                  {bearer.documents?.length ? ` · ${bearer.documents.length} docs` : ''}
                </span>
                <span className="flex gap-2">
                  <button type="button" className="text-boss-gold" onClick={() => void reviewAdminKyc(bearer.id, 'approve').then(refresh)}>
                    Approve
                  </button>
                  <button type="button" onClick={() => void reviewAdminKyc(bearer.id, 'reject', reason || 'KYC rejected').then(refresh)}>
                    Reject
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">Internal drivers</h2>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault()
            void inviteInternalDriver({ ...driverInvite, vehicle_type: 'bike' })
              .then(refresh)
              .catch((err) => setError(getErrorMessage(err)))
          }}
        >
          <input value={driverInvite.name} onChange={(e) => setDriverInvite((p) => ({ ...p, name: e.target.value }))} placeholder="Name" className="rounded border border-border bg-background px-2 py-2 text-sm" />
          <input value={driverInvite.email} onChange={(e) => setDriverInvite((p) => ({ ...p, email: e.target.value }))} placeholder="Email" className="rounded border border-border bg-background px-2 py-2 text-sm" />
          <input value={driverInvite.phone} onChange={(e) => setDriverInvite((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone" className="rounded border border-border bg-background px-2 py-2 text-sm" />
          <button type="submit" className="rounded bg-boss-gold text-sm font-bold text-black">
            Invite
          </button>
        </form>
        <ul className="mt-3 space-y-1 text-sm">
          {internal.map((driver) => (
            <li key={driver.id}>
              {driver.display_name} · {driver.status} · {driver.employee_id || 'no employee id'}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">Payout batches</h2>
        <ul className="mt-3 space-y-1 text-sm">
          {payouts.map((row) => (
            <li key={String(row.id)} className="flex justify-between">
              <span>
                {String(row.status)} · J${(Number(row.netCents ?? row.net_cents ?? 0) / 100).toFixed(0)}
              </span>
              {row.status !== 'settled' && (
                <button type="button" className="text-boss-gold" onClick={() => void settleAdminPayout(String(row.id)).then(refresh)}>
                  Settle
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
