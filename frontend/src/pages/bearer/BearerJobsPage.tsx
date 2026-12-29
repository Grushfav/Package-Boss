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
import { DeliveryMap } from '../../components/maps/DeliveryMap'
import { useAuth } from '../../context/AuthContext'

const NEXT: Record<string, string> = {
  assigned: 'en_route_pickup',
  en_route_pickup: 'picked_up',
  picked_up: 'in_progress',
  in_progress: 'en_route_dropoff',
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

  async function refresh() {
    setMe(await fetchBearerMe())
    setJobs(await fetchBearerJobs())
    setOpenJobs(await fetchOpenBearerJobs())
    setVehicles(await fetchBearerVehicles())
  }

  useEffect(() => {
    void refresh().catch((err) => setError(getErrorMessage(err)))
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

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-black">Bearer jobs</h1>
        <button type="button" onClick={logout} className="text-sm text-muted">
          Sign out
        </button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {me && (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <p>
            {me.display_name} · KYC {me.kyc_status} · {me.status}
          </p>
          {me.kyc_status !== 'approved' && (
            <input
              className="mt-3"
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
          )}
          {vehicles.length > 0 && (
            <select
              value={vehicleId}
              onChange={(event) => setVehicleId(event.target.value)}
              className="mt-3 w-full rounded-lg border border-border bg-background px-2 py-2"
            >
              <option value="">Shared fleet vehicle</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.vehicle_type} · {vehicle.plate_number}
                </option>
              ))}
            </select>
          )}
          <button type="button" onClick={() => void toggleOnline()} className="mt-3 rounded-full bg-boss-gold px-4 py-2 text-sm font-bold text-black">
            {me.online ? 'Go offline' : 'Go online'}
          </button>
        </div>
      )}

      {active && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <p className="font-bold">
            {active.reference} · {active.status.replaceAll('_', ' ')}
          </p>
          <DeliveryMap
            className="h-56"
            pins={[
              { lat: active.pickup_lat, lng: active.pickup_lng },
              { lat: active.dropoff_lat, lng: active.dropoff_lng, color: '#22c55e' },
            ]}
          />
          {NEXT[active.status] && (
            <button
              type="button"
              onClick={() => void advanceBearerJob(active.id, NEXT[active.status]).then(refresh)}
              className="rounded-full bg-boss-gold px-4 py-2 text-sm font-bold text-black"
            >
              Mark {NEXT[active.status].replaceAll('_', ' ')}
            </button>
          )}
          {active.source_type === 'freight_handoff' && (
            <div className="flex gap-2">
              <input value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan tracking / QR" className="flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm" />
              <button type="button" onClick={() => void scanBearerPickup(active.id, scan).then(refresh)} className="rounded-lg border border-border px-3 text-sm">
                Scan
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <input value={pod} onChange={(e) => setPod(e.target.value)} placeholder="POD code" className="flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm" />
            <button type="button" onClick={() => void submitBearerPod(active.id, pod).then(refresh)} className="rounded-lg bg-boss-gold px-3 text-sm font-bold text-black">
              Complete
            </button>
          </div>
        </section>
      )}

      <section>
        <h2 className="font-bold">Open jobs</h2>
        <ul className="mt-2 space-y-2">
          {openJobs.map((job) => (
            <li key={job.id} className="flex items-center justify-between rounded-xl border border-border bg-card p-3 text-sm">
              <span>
                {job.reference} · {job.pickup_parish} → {job.dropoff_parish}
              </span>
              <button type="button" onClick={() => void claimBearerJob(job.id).then(refresh)} className="text-boss-gold">
                Claim
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
