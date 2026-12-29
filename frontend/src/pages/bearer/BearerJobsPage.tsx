import { Phone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getErrorMessage } from '../../api/client'
import {
  addBearerDocument,
  advanceBearerJob,
  claimBearerJob,
  fetchBearerJobs,
  fetchBearerMe,
  fetchBearerVehicles,
  fetchOpenBearerJobs,
  postBearerGps,
  scanBearerPickup,
  setBearerOnline,
  submitBearerPod,
  uploadDeliveryFile,
  type BearerProfile,
  type CourierVehicle,
  type DeliveryJob,
} from '../../api/deliveries'
import { ConfirmDialog } from '../../components/delivery/ConfirmDialog'
import { StatusBadge } from '../../components/delivery/StatusBadge'
import { DeliveryMap } from '../../components/maps/DeliveryMap'
import { useAuth } from '../../context/AuthContext'
import { DELIVERY_NOTES_LABEL, statusMeta, vehicleLabel } from '../../lib/deliveryUi'

const NEXT: Record<string, string> = {
  assigned: 'en_route_pickup',
  en_route_pickup: 'picked_up',
  picked_up: 'in_progress',
  in_progress: 'en_route_dropoff',
}

const NEXT_LABEL: Record<string, string> = {
  en_route_pickup: 'Start trip to pickup',
  picked_up: 'Mark picked up',
  in_progress: 'Start trip to drop-off',
  en_route_dropoff: 'Arriving at drop-off',
}

export function BearerJobsPage() {
  const { logout } = useAuth()
  const [me, setMe] = useState<BearerProfile | null>(null)
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [openJobs, setOpenJobs] = useState<DeliveryJob[]>([])
  const [vehicles, setVehicles] = useState<CourierVehicle[]>([])
  const [vehicleId, setVehicleId] = useState('')
  const [pod, setPod] = useState('')
  const [scan, setScan] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [confirmClaim, setConfirmClaim] = useState<DeliveryJob | null>(null)

  async function refresh() {
    setMe(await fetchBearerMe())
    setJobs(await fetchBearerJobs())
    setOpenJobs(await fetchOpenBearerJobs())
    setVehicles(await fetchBearerVehicles())
  }

  useEffect(() => {
    void refresh()
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const active = jobs.find((job) => !['completed', 'cancelled', 'exception'].includes(job.status))
    if (!me?.online || !active) return
    const watch = navigator.geolocation.watchPosition((position) => {
      void postBearerGps(active.id, position.coords.latitude, position.coords.longitude)
    })
    return () => navigator.geolocation.clearWatch(watch)
  }, [jobs, me?.online])

  async function toggleOnline() {
    if (!me) return
    try {
      const bearer = await setBearerOnline({ online: !me.online, vehicle_id: vehicleId || undefined })
      setMe(bearer)
      await refresh()
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  const active = jobs.find((job) => !['completed', 'cancelled'].includes(job.status))

  if (loading) return <p className="p-6 text-sm text-muted">Loading driver jobs…</p>

  return (
    <div className="mx-auto max-w-3xl space-y-4 overflow-x-hidden px-4 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black">Driver jobs</h1>
          <p className="text-sm text-muted">Go online, claim a job, and update each stop.</p>
        </div>
        <button type="button" onClick={logout} className="min-h-11 text-sm text-muted">
          Sign out
        </button>
      </div>
      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      {me && (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">{me.display_name}</p>
            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${me.online ? 'bg-boss-green/15 text-boss-green' : 'bg-border text-muted'}`}>
              {me.online ? 'Online' : 'Offline'}
            </span>
          </div>
          <p className="mt-1 text-muted">
            Documents {me.kyc_status} · {me.status} · {vehicleLabel(me.vehicle_type)}
          </p>
          {me.kyc_status !== 'approved' && (
            <label className="mt-3 block">
              Upload driver licence
              <input
                className="mt-2 block w-full text-sm"
                type="file"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  void uploadDeliveryFile(file, 'kyc')
                    .then((key) => addBearerDocument('drivers_license', key))
                    .then(refresh)
                    .catch((err) => setError(getErrorMessage(err)))
                }}
              />
            </label>
          )}
          {vehicles.length > 0 && (
            <label className="mt-3 block">
              Vehicle
              <select
                value={vehicleId}
                onChange={(event) => setVehicleId(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
              >
                <option value="">Shared fleet vehicle</option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicleLabel(vehicle.vehicle_type)} · {vehicle.plate_number}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => void toggleOnline()}
            className="mt-3 min-h-12 w-full rounded-xl bg-boss-gold text-sm font-bold text-black"
          >
            {me.online ? 'Go offline' : 'Go online'}
          </button>
        </div>
      )}

      {active && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-black">{active.reference}</p>
            <StatusBadge status={active.status} />
          </div>
          <p className="text-sm text-muted">{statusMeta(active.status).next}</p>
          <p className="text-sm">
            {active.pickup_line} → {active.dropoff_line}
          </p>
          {(active.pickup_notes || active.dropoff_notes) && (
            <p className="text-sm">
              <span className="font-semibold">{DELIVERY_NOTES_LABEL}: </span>
              {active.pickup_notes || active.dropoff_notes}
            </p>
          )}
          <DeliveryMap
            className="h-56"
            pins={[
              { lat: active.pickup_lat, lng: active.pickup_lng, color: '#eab308', label: 'Pickup' },
              { lat: active.dropoff_lat, lng: active.dropoff_lng, color: '#22c55e', label: 'Drop-off' },
            ]}
          />
          {NEXT[active.status] && (
            <button
              type="button"
              onClick={() => void advanceBearerJob(active.id, NEXT[active.status]).then(refresh).catch((err) => setError(getErrorMessage(err)))}
              className="min-h-12 w-full rounded-xl bg-boss-gold text-sm font-bold text-black"
            >
              {NEXT_LABEL[NEXT[active.status]]}
            </button>
          )}
          {active.source_type === 'freight_handoff' && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan tracking or QR" aria-label="Scan tracking or QR" className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base sm:flex-1" />
            <button type="button" onClick={() => void scanBearerPickup(active.id, scan).then(refresh)} className="min-h-11 rounded-xl border border-border px-3 text-sm">
              Scan
            </button>
          </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input value={pod} onChange={(e) => setPod(e.target.value)} placeholder="Proof-of-delivery code" aria-label="Proof-of-delivery code" className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base sm:flex-1" />
            <button
              type="button"
              onClick={() => void submitBearerPod(active.id, pod).then(refresh).catch((err) => setError(getErrorMessage(err)))}
              className="min-h-11 w-full rounded-xl bg-boss-gold px-4 text-sm font-bold text-black sm:w-auto"
            >
              Complete
            </button>
          </div>
          {active.driver?.phone_masked && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Phone className="h-4 w-4" aria-hidden />
              Customer phone is shared after assignment when available.
            </p>
          )}
        </section>
      )}

      <section>
        <h2 className="font-black">Open jobs</h2>
        {openJobs.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-border bg-card px-4 py-6 text-sm text-muted">No open jobs right now. Stay online and check again shortly.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {openJobs.map((job) => (
              <li key={job.id} className="rounded-2xl border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{job.reference}</p>
                    <p className="text-sm text-muted">
                      {job.pickup_parish} → {job.dropoff_parish} · {vehicleLabel(job.recommended_vehicle)}
                    </p>
                  </div>
                  <button type="button" onClick={() => setConfirmClaim(job)} className="min-h-11 rounded-xl bg-boss-gold px-4 text-sm font-bold text-black">
                    Claim
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(confirmClaim)}
        title={confirmClaim ? `Claim ${confirmClaim.reference}?` : ''}
        body="You will be responsible for pickup and drop-off."
        confirmLabel="Claim job"
        onClose={() => setConfirmClaim(null)}
        onConfirm={() => {
          if (!confirmClaim) return
          void claimBearerJob(confirmClaim.id)
            .then(refresh)
            .catch((err) => setError(getErrorMessage(err)))
            .finally(() => setConfirmClaim(null))
        }}
      />
    </div>
  )
}
