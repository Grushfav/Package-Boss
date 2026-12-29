import { useEffect, useState } from 'react'
import { getErrorMessage } from '../../api/client'
import {
  addCourierDocument,
  addCourierVehicle,
  assignCourierJob,
  fetchCourierBearers,
  fetchCourierEarnings,
  downloadCourierEarningsCsv,
  fetchCourierJobs,
  fetchCourierOpenJobs,
  fetchCourierProfile,
  inviteCourierBearer,
  setCourierBearerStatus,
  subscribeDispatchStream,
  updateCourierProfile,
  uploadDeliveryFile,
  type BearerProfile,
  type CourierOrg,
  type CourierVehicle,
  type DeliveryJob,
} from '../../api/deliveries'
import { ConfirmDialog } from '../../components/delivery/ConfirmDialog'
import { StatusBadge } from '../../components/delivery/StatusBadge'
import { DeliveryMap } from '../../components/maps/DeliveryMap'
import { useAuth } from '../../context/AuthContext'
import { DELIVERY_NOTES_LABEL, formatJmdFromCents, vehicleLabel } from '../../lib/deliveryUi'

const PARISHES = [
  'Kingston',
  'St. Andrew',
  'St. Thomas',
  'Portland',
  'St. Mary',
  'St. Ann',
  'Trelawny',
  'St. James',
  'Hanover',
  'Westmoreland',
  'St. Elizabeth',
  'Manchester',
  'Clarendon',
  'St. Catherine',
]
const TIERS = ['bike', 'car', 'van_truck']

export function CourierPortalPage() {
  const { logout } = useAuth()
  const [org, setOrg] = useState<CourierOrg | null>(null)
  const [vehicles, setVehicles] = useState<CourierVehicle[]>([])
  const [drivers, setDrivers] = useState<BearerProfile[]>([])
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [openJobs, setOpenJobs] = useState<DeliveryJob[]>([])
  const [payouts, setPayouts] = useState<Array<{ id: string; net_cents: number; status: string }>>([])
  const [hours, setHours] = useState('08:00-18:00')
  const [payout, setPayout] = useState({ payout_bank_name: '', payout_account_name: '', payout_account_number: '' })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [inviteUrl, setInviteUrl] = useState('')
  const [invite, setInvite] = useState({ name: '', email: '', phone: '', vehicle_type: 'bike' })
  const [vehicle, setVehicle] = useState({ vehicle_type: 'bike', plate_number: '', make: '', color: '' })
  const [confirm, setConfirm] = useState<null | { title: string; body: string; run: () => Promise<void> }>(null)

  async function refresh() {
    const profile = await fetchCourierProfile()
    setOrg(profile.org)
    setVehicles(profile.vehicles)
    setHours(String(profile.org.service_hours?.label ?? '08:00-18:00'))
    setPayout({
      payout_bank_name: profile.org.payout_bank_name ?? '',
      payout_account_name: profile.org.payout_account_name ?? '',
      payout_account_number: profile.org.payout_account_number ?? '',
    })
    setDrivers(await fetchCourierBearers())
    setJobs(await fetchCourierJobs())
    setOpenJobs(await fetchCourierOpenJobs())
    setPayouts(await fetchCourierEarnings())
  }

  useEffect(() => {
    void refresh().catch((err) => setError(getErrorMessage(err)))
    return subscribeDispatchStream(() => {
      void refresh().catch(() => {})
    })
  }, [])

  if (!org) return <p className="p-6 text-sm text-muted">{error || 'Loading courier portal…'}</p>

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{org.status.replaceAll('_', ' ')}</p>
          <h1 className="text-2xl font-black">{org.business_name}</h1>
          <p className="text-sm text-muted">Assign drivers, claim open jobs, and keep payout details current.</p>
        </div>
        <button type="button" onClick={logout} className="min-h-11 shrink-0 whitespace-nowrap text-sm text-muted">
          Sign out
        </button>
      </div>
      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      {notice && <p className="rounded-xl bg-boss-green/10 px-3 py-2 text-sm text-boss-green">{notice}</p>}
      {org.review_reason && <p className="text-sm text-amber-200">{org.review_reason}</p>}

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-black">Company documents</h2>
        <label className="mt-3 block text-sm">
          Upload business registration
          <input
            className="mt-2 block w-full text-sm"
            type="file"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              void uploadDeliveryFile(file, 'kyb')
                .then((key) => addCourierDocument('business_registration', key))
                .then(() => refresh())
                .catch((err) => setError(getErrorMessage(err)))
            }}
          />
        </label>
        <ul className="mt-3 space-y-1 text-sm">
          {org.documents.length === 0 && <li className="text-muted">No documents uploaded yet.</li>}
          {org.documents.map((doc) => (
            <li key={doc.id}>
              {doc.doc_type.replaceAll('_', ' ')} · {doc.status}
              {doc.expires_at ? ` · expires ${doc.expires_at.slice(0, 10)}` : ''}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-black">Payout details</h2>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            void updateCourierProfile({
              ...payout,
              accepted_tiers: org.accepted_tiers.length ? org.accepted_tiers : TIERS,
              vehicle_types: org.vehicle_types.length ? org.vehicle_types : TIERS,
              service_hours: { label: hours },
            })
              .then((profile) => {
                setOrg(profile.org)
                setNotice('Payout details saved.')
              })
              .catch((err) => setError(getErrorMessage(err)))
          }}
        >
          <label className="text-sm">Bank<input value={payout.payout_bank_name} onChange={(e) => setPayout((p) => ({ ...p, payout_bank_name: e.target.value }))} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" /></label>
          <label className="text-sm">Account name<input value={payout.payout_account_name} onChange={(e) => setPayout((p) => ({ ...p, payout_account_name: e.target.value }))} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" /></label>
          <label className="text-sm">Account number<input value={payout.payout_account_number} onChange={(e) => setPayout((p) => ({ ...p, payout_account_number: e.target.value }))} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" /></label>
          <label className="text-sm">Service hours<input value={hours} onChange={(e) => setHours(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base" /></label>
          <button type="submit" className="min-h-11 rounded-xl bg-boss-gold text-sm font-bold text-black sm:col-span-2">
            Save payout details
          </button>
        </form>
        <div className="mt-3 flex flex-wrap gap-2">
          {TIERS.map((tier) => {
            const checked = org.accepted_tiers.includes(tier) || org.vehicle_types.includes(tier)
            return (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  const next = checked ? org.vehicle_types.filter((item) => item !== tier) : [...new Set([...org.vehicle_types, tier])]
                  void updateCourierProfile({ accepted_tiers: next, vehicle_types: next })
                    .then((profile) => setOrg(profile.org))
                    .catch((err) => setError(getErrorMessage(err)))
                }}
                className={`min-h-11 rounded-full px-4 text-sm ${checked ? 'bg-boss-gold font-bold text-black' : 'border border-border'}`}
              >
                {vehicleLabel(tier)}
              </button>
            )
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-black">Service area</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {PARISHES.map((parish) => {
            const checked = org.parishes.includes(parish)
            return (
              <button
                key={parish}
                type="button"
                onClick={() => {
                  const parishes = checked ? org.parishes.filter((item) => item !== parish) : [...org.parishes, parish]
                  void updateCourierProfile({ parishes })
                    .then((profile) => setOrg(profile.org))
                    .catch((err) => setError(getErrorMessage(err)))
                }}
                className={`min-h-11 rounded-full px-3 text-sm ${checked ? 'bg-boss-gold font-bold text-black' : 'border border-border'}`}
              >
                {parish}
              </button>
            )
          })}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-black">Vehicles</h2>
          <form
            className="mt-3 grid grid-cols-2 gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void addCourierVehicle(vehicle)
                .then(() => refresh())
                .catch((err) => setError(getErrorMessage(err)))
            }}
          >
            <select value={vehicle.vehicle_type} onChange={(event) => setVehicle((prev) => ({ ...prev, vehicle_type: event.target.value }))} className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" aria-label="Vehicle type">
              <option value="bike">Bike</option>
              <option value="car">Car</option>
              <option value="van_truck">Van / truck</option>
            </select>
            <input value={vehicle.plate_number} onChange={(event) => setVehicle((prev) => ({ ...prev, plate_number: event.target.value }))} placeholder="Plate" aria-label="Plate number" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
            <button type="submit" className="col-span-2 min-h-11 rounded-xl bg-boss-gold text-sm font-bold text-black">
              Add vehicle
            </button>
          </form>
          <ul className="mt-3 space-y-1 text-sm">
            {vehicles.length === 0 && <li className="text-muted">No vehicles yet.</li>}
            {vehicles.map((item) => (
              <li key={item.id}>
                {vehicleLabel(item.vehicle_type)} · {item.plate_number}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-black">Drivers</h2>
          <form
            className="mt-3 grid gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void inviteCourierBearer(invite)
                .then((result) => {
                  setInviteUrl(result.invite_url ?? '')
                  setNotice('Driver invite created.')
                  return refresh()
                })
                .catch((err) => setError(getErrorMessage(err)))
            }}
          >
            <input value={invite.name} onChange={(e) => setInvite((p) => ({ ...p, name: e.target.value }))} placeholder="Name" aria-label="Driver name" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
            <input value={invite.email} onChange={(e) => setInvite((p) => ({ ...p, email: e.target.value }))} placeholder="Email" aria-label="Driver email" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
            <input value={invite.phone} onChange={(e) => setInvite((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone" aria-label="Driver phone" className="min-h-11 rounded-xl border border-border bg-background px-3 text-base" />
            <button type="submit" className="min-h-11 rounded-xl bg-boss-gold text-sm font-bold text-black">
              Invite driver
            </button>
          </form>
          {inviteUrl && <p className="mt-2 break-all text-xs text-muted">{inviteUrl}</p>}
          <ul className="mt-3 space-y-2 text-sm">
            {drivers.length === 0 && <li className="text-muted">No drivers yet.</li>}
            {drivers.map((driver) => (
              <li key={driver.id} className="rounded-xl border border-border p-3">
                <p>
                  {driver.display_name} · {driver.status} · {driver.online ? 'Online' : 'Offline'} · {driver.completed_count} trips
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {driver.status !== 'active' && (
                    <button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm text-boss-gold" onClick={() => void setCourierBearerStatus(driver.id, 'active').then(refresh)}>
                      Activate
                    </button>
                  )}
                  <button
                    type="button"
                    className="min-h-11 rounded-xl border border-border px-3 text-sm"
                    onClick={() =>
                      setConfirm({
                        title: `Suspend ${driver.display_name}?`,
                        body: 'This driver will stop receiving jobs until activated again.',
                        run: () => setCourierBearerStatus(driver.id, 'suspended').then(() => undefined),
                      })
                    }
                  >
                    Suspend
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-black">Open jobs</h2>
        {openJobs.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No open jobs in your area right now.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {openJobs.map((job) => (
              <li key={job.id} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">
                    {job.reference} · {vehicleLabel(job.recommended_vehicle)}
                  </p>
                  <StatusBadge status={job.status} />
                </div>
                <p className="mt-1 text-muted">
                  {job.pickup_line} → {job.dropoff_line}
                </p>
                {job.pickup_notes && (
                  <p className="mt-1 text-xs text-muted">
                    {DELIVERY_NOTES_LABEL}: {job.pickup_notes}
                  </p>
                )}
                <label className="mt-2 block">
                  Assign driver
                  <select
                    className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
                    defaultValue=""
                    onChange={(event) => {
                      if (!event.target.value) return
                      void assignCourierJob(job.id, event.target.value)
                        .then(refresh)
                        .catch((err) => setError(getErrorMessage(err)))
                    }}
                  >
                    <option value="">Choose a driver</option>
                    {drivers
                      .filter((driver) => driver.status === 'active')
                      .map((driver) => (
                        <option key={driver.id} value={driver.id}>
                          {driver.display_name}
                        </option>
                      ))}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-black">Active dispatch</h2>
        <DeliveryMap className="mt-3 h-72" pins={jobs.map((job) => ({ id: job.id, lat: job.pickup_lat, lng: job.pickup_lng, label: job.reference }))} />
        <ul className="mt-4 space-y-3">
          {jobs.length === 0 && <li className="text-sm text-muted">No assigned jobs.</li>}
          {jobs.map((job) => (
            <li key={job.id} className="rounded-xl border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{job.reference}</p>
                <StatusBadge status={job.status} />
              </div>
              <p className="mt-1 text-muted">
                {job.pickup_line} → {job.dropoff_line}
              </p>
              {(job.status === 'pending_dispatch' || job.status === 'assigned') && (
                <select
                  className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
                  defaultValue=""
                  aria-label={`Assign driver for ${job.reference}`}
                  onChange={(event) => {
                    if (!event.target.value) return
                    void assignCourierJob(job.id, event.target.value)
                      .then(refresh)
                      .catch((err) => setError(getErrorMessage(err)))
                  }}
                >
                  <option value="">{job.status === 'assigned' ? 'Reassign driver' : 'Assign driver'}</option>
                  {drivers
                    .filter((driver) => driver.status === 'active')
                    .map((driver) => (
                      <option key={driver.id} value={driver.id}>
                        {driver.display_name}
                      </option>
                    ))}
                </select>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-black">Earnings</h2>
          <button type="button" className="min-h-11 text-sm font-semibold text-boss-gold" onClick={() => void downloadCourierEarningsCsv().catch((err) => setError(getErrorMessage(err)))}>
            Download CSV
          </button>
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          {payouts.length === 0 && <li className="text-muted">No payouts yet.</li>}
          {payouts.map((row) => (
            <li key={row.id}>
              {formatJmdFromCents(row.net_cents)} · {row.status}
            </li>
          ))}
        </ul>
      </section>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ''}
        body={confirm?.body ?? ''}
        confirmLabel="Suspend"
        danger
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return
          void confirm
            .run()
            .then(() => refresh())
            .catch((err) => setError(getErrorMessage(err)))
            .finally(() => setConfirm(null))
        }}
      />
    </div>
  )
}
