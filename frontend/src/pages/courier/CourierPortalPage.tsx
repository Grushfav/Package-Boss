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
import { DeliveryMap } from '../../components/maps/DeliveryMap'
import { useAuth } from '../../context/AuthContext'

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
  const [bearers, setBearers] = useState<BearerProfile[]>([])
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [openJobs, setOpenJobs] = useState<DeliveryJob[]>([])
  const [payouts, setPayouts] = useState<Array<{ id: string; net_cents: number; status: string }>>([])
  const [hours, setHours] = useState('08:00-18:00')
  const [payout, setPayout] = useState({ payout_bank_name: '', payout_account_name: '', payout_account_number: '' })
  const [error, setError] = useState('')
  const [inviteUrl, setInviteUrl] = useState('')
  const [invite, setInvite] = useState({ name: '', email: '', phone: '', vehicle_type: 'bike' })
  const [vehicle, setVehicle] = useState({ vehicle_type: 'bike', plate_number: '', make: '', color: '' })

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
    setBearers(await fetchCourierBearers())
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
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{org.status.replaceAll('_', ' ')}</p>
          <h1 className="text-2xl font-black">{org.business_name}</h1>
        </div>
        <button type="button" onClick={logout} className="text-sm text-muted">
          Sign out
        </button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {org.review_reason && <p className="text-sm text-amber-300">{org.review_reason}</p>}

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">KYB documents</h2>
        <input
          className="mt-3"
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
        <ul className="mt-3 space-y-1 text-sm">
          {org.documents.map((doc) => (
            <li key={doc.id}>
              {doc.doc_type} · {doc.status}
              {doc.expires_at ? ` · expires ${doc.expires_at.slice(0, 10)}` : ''}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">Profile and payout</h2>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault()
            void updateCourierProfile({
              ...payout,
              accepted_tiers: org.accepted_tiers.length ? org.accepted_tiers : TIERS,
              vehicle_types: org.vehicle_types.length ? org.vehicle_types : TIERS,
              service_hours: { label: hours },
            })
              .then((profile) => setOrg(profile.org))
              .catch((err) => setError(getErrorMessage(err)))
          }}
        >
          <input value={payout.payout_bank_name} onChange={(e) => setPayout((p) => ({ ...p, payout_bank_name: e.target.value }))} placeholder="Bank" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
          <input value={payout.payout_account_name} onChange={(e) => setPayout((p) => ({ ...p, payout_account_name: e.target.value }))} placeholder="Account name" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
          <input value={payout.payout_account_number} onChange={(e) => setPayout((p) => ({ ...p, payout_account_number: e.target.value }))} placeholder="Account number" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
          <input value={hours} onChange={(e) => setHours(e.target.value)} placeholder="Service hours" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
          <button type="submit" className="rounded-lg bg-boss-gold py-2 text-sm font-bold text-black">
            Save profile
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
                  const next = checked
                    ? org.vehicle_types.filter((item) => item !== tier)
                    : [...new Set([...org.vehicle_types, tier])]
                  void updateCourierProfile({ accepted_tiers: next, vehicle_types: next })
                    .then((profile) => setOrg(profile.org))
                    .catch((err) => setError(getErrorMessage(err)))
                }}
                className={`rounded-full px-3 py-1 text-xs ${checked ? 'bg-boss-gold text-black' : 'border border-border'}`}
              >
                {tier.replace('_', '/')}
              </button>
            )
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">Service area</h2>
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
                className={`rounded-full px-3 py-1 text-xs ${checked ? 'bg-boss-gold text-black' : 'border border-border'}`}
              >
                {parish}
              </button>
            )
          })}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">Fleet</h2>
          <form
            className="mt-3 grid grid-cols-2 gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void addCourierVehicle(vehicle)
                .then(() => refresh())
                .catch((err) => setError(getErrorMessage(err)))
            }}
          >
            <select
              value={vehicle.vehicle_type}
              onChange={(event) => setVehicle((prev) => ({ ...prev, vehicle_type: event.target.value }))}
              className="rounded-lg border border-border bg-background px-2 py-2 text-sm"
            >
              <option value="bike">Bike</option>
              <option value="car">Car</option>
              <option value="van_truck">Van/Truck</option>
            </select>
            <input
              value={vehicle.plate_number}
              onChange={(event) => setVehicle((prev) => ({ ...prev, plate_number: event.target.value }))}
              placeholder="Plate"
              className="rounded-lg border border-border bg-background px-2 py-2 text-sm"
            />
            <button type="submit" className="col-span-2 rounded-lg bg-boss-gold py-2 text-sm font-bold text-black">
              Add vehicle
            </button>
          </form>
          <ul className="mt-3 space-y-1 text-sm">
            {vehicles.map((item) => (
              <li key={item.id}>
                {item.vehicle_type} · {item.plate_number}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">Bearers</h2>
          <form
            className="mt-3 grid gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void inviteCourierBearer(invite)
                .then((result) => {
                  setInviteUrl(result.invite_url ?? '')
                  return refresh()
                })
                .catch((err) => setError(getErrorMessage(err)))
            }}
          >
            <input value={invite.name} onChange={(e) => setInvite((p) => ({ ...p, name: e.target.value }))} placeholder="Name" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
            <input value={invite.email} onChange={(e) => setInvite((p) => ({ ...p, email: e.target.value }))} placeholder="Email" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
            <input value={invite.phone} onChange={(e) => setInvite((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" />
            <button type="submit" className="rounded-lg bg-boss-gold py-2 text-sm font-bold text-black">
              Invite bearer
            </button>
          </form>
          {inviteUrl && <p className="mt-2 break-all text-xs text-muted">{inviteUrl}</p>}
          <ul className="mt-3 space-y-2 text-sm">
            {bearers.map((bearer) => (
              <li key={bearer.id} className="flex items-center justify-between gap-2">
                <span>
                  {bearer.display_name} · {bearer.status} · {bearer.online ? 'online' : 'offline'} · {bearer.completed_count} trips
                </span>
                <span className="flex gap-1">
                  {bearer.status !== 'active' && (
                    <button type="button" className="text-xs text-boss-gold" onClick={() => void setCourierBearerStatus(bearer.id, 'active').then(refresh)}>
                      Activate
                    </button>
                  )}
                  <button type="button" className="text-xs text-boss-gold" onClick={() => void setCourierBearerStatus(bearer.id, 'suspended').then(refresh)}>
                    Suspend
                  </button>
                  <button type="button" className="text-xs text-red-400" onClick={() => void setCourierBearerStatus(bearer.id, 'removed').then(refresh)}>
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">Claim board</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {openJobs.map((job) => (
            <li key={job.id} className="rounded-xl border border-border p-3">
              <p className="font-semibold">
                {job.reference} · {job.recommended_vehicle.replace('_', '/')}
              </p>
              <p className="text-muted">
                {job.pickup_line} → {job.dropoff_line}
              </p>
              {job.pickup_notes && <p className="text-xs text-muted">Notes: {job.pickup_notes}</p>}
              <select
                className="mt-2 rounded-lg border border-border bg-background px-2 py-1"
                defaultValue=""
                onChange={(event) => {
                  if (!event.target.value) return
                  void assignCourierJob(job.id, event.target.value)
                    .then(refresh)
                    .catch((err) => setError(getErrorMessage(err)))
                }}
              >
                <option value="">Assign bearer</option>
                {bearers
                  .filter((bearer) => bearer.status === 'active')
                  .map((bearer) => (
                    <option key={bearer.id} value={bearer.id}>
                      {bearer.display_name}
                    </option>
                  ))}
              </select>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="font-bold">Dispatch</h2>
        <DeliveryMap
          className="mt-3 h-72"
          pins={jobs.map((job) => ({ lat: job.pickup_lat, lng: job.pickup_lng }))}
        />
        <ul className="mt-4 space-y-3">
          {jobs.map((job) => (
            <li key={job.id} className="rounded-xl border border-border p-3 text-sm">
              <p className="font-semibold">
                {job.reference} · {job.status.replaceAll('_', ' ')}
              </p>
              <p className="text-muted">
                {job.pickup_line} → {job.dropoff_line}
              </p>
              {job.pickup_notes && <p className="text-xs text-muted">Route notes: {job.pickup_notes}</p>}
              {(job.status === 'pending_dispatch' || job.status === 'assigned') && (
                <select
                  className="mt-2 rounded-lg border border-border bg-background px-2 py-1"
                  defaultValue=""
                  onChange={(event) => {
                    if (!event.target.value) return
                    void assignCourierJob(job.id, event.target.value)
                      .then(refresh)
                      .catch((err) => setError(getErrorMessage(err)))
                  }}
                >
                  <option value="">{job.status === 'assigned' ? 'Reassign bearer' : 'Assign bearer'}</option>
                  {bearers
                    .filter((bearer) => bearer.status === 'active')
                    .map((bearer) => (
                      <option key={bearer.id} value={bearer.id}>
                        {bearer.display_name}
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
          <h2 className="font-bold">Earnings</h2>
          <button type="button" className="text-sm text-boss-gold" onClick={() => void downloadCourierEarningsCsv().catch((err) => setError(getErrorMessage(err)))}>
            CSV
          </button>
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          {payouts.map((row) => (
            <li key={row.id}>
              J${(row.net_cents / 100).toFixed(0)} · {row.status}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
