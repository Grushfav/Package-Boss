import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { fetchDelivery, subscribeDeliveryStream, type DeliveryJob } from '../../api/deliveries'
import { DeliveryMap } from '../../components/maps/DeliveryMap'

const LIFECYCLE = [
  'pending_dispatch',
  'assigned',
  'en_route_pickup',
  'picked_up',
  'in_progress',
  'en_route_dropoff',
  'delivered_pending_capture',
  'completed',
]

export function DeliveryTrackingPage() {
  const { deliveryId } = useParams()
  const [job, setJob] = useState<DeliveryJob | null>(null)
  const [error, setError] = useState('')
  const [driver, setDriver] = useState<{ lat: number; lng: number } | null>(null)
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null)

  useEffect(() => {
    if (!deliveryId) return
    void fetchDelivery(deliveryId)
      .then((row) => {
        setJob(row)
        setEtaSeconds(row.duration_seconds)
        if (row.last_bearer_lat != null && row.last_bearer_lng != null) {
          setDriver({ lat: row.last_bearer_lat, lng: row.last_bearer_lng })
        }
      })
      .catch((err) => setError(getErrorMessage(err)))
    return subscribeDeliveryStream(deliveryId, (payload) => {
      if (payload.lat != null && payload.lng != null) {
        setDriver({ lat: Number(payload.lat), lng: Number(payload.lng) })
      }
      if (payload.eta_seconds != null) setEtaSeconds(Number(payload.eta_seconds))
      void fetchDelivery(deliveryId)
        .then((row) => {
          setJob(row)
          if (row.duration_seconds != null) setEtaSeconds(row.duration_seconds)
        })
        .catch(() => {})
    })
  }, [deliveryId])

  if (error) return <p className="text-sm text-red-400">{error}</p>
  if (!job) return <p className="text-sm text-muted">Loading tracking…</p>

  const currentIndex = LIFECYCLE.indexOf(job.status)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/dashboard/local-delivery" className="text-sm font-semibold text-boss-gold">
        ← Local delivery
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{job.reference}</p>
        <h2 className="text-2xl font-black">{job.status.replaceAll('_', ' ')}</h2>
        {job.status !== 'completed' && etaSeconds != null && (
          <p className="text-sm text-muted">ETA about {Math.max(1, Math.round(etaSeconds / 60))} min</p>
        )}
      </div>
      <DeliveryMap
        className="h-80"
        pins={[
          { lat: job.pickup_lat, lng: job.pickup_lng, color: '#eab308' },
          { lat: job.dropoff_lat, lng: job.dropoff_lng, color: '#22c55e' },
        ]}
        driver={driver}
      />
      <ol className="space-y-2">
        {LIFECYCLE.map((status, index) => (
          <li key={status} className={`text-sm ${index <= currentIndex ? 'font-semibold' : 'text-muted'}`}>
            {status.replaceAll('_', ' ')}
          </li>
        ))}
      </ol>
      {job.pod_code && (
        <p className="rounded-xl border border-boss-gold/40 bg-boss-gold/10 px-4 py-3 font-bold">Share POD {job.pod_code}</p>
      )}
      {job.driver && (
        <div className="rounded-xl border border-border bg-card p-4 text-sm">
          <p className="font-bold">{job.driver.first_name}</p>
          <p className="text-muted">
            {job.driver.org_name} · {job.driver.vehicle_color} {job.driver.vehicle_make} · {job.driver.plate_number}
          </p>
          <p className="text-muted">{job.driver.phone_masked}</p>
        </div>
      )}
      <div className="rounded-xl border border-dashed border-border bg-card/50 p-4 text-sm text-muted">
        Sponsored slot reserved for in-tracking campaigns.
      </div>
    </div>
  )
}
