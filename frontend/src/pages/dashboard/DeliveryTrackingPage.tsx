import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { fetchDelivery, subscribeDeliveryStream, type DeliveryJob } from '../../api/deliveries'
import { DeliveryTimeline } from '../../components/delivery/DeliveryTimeline'
import { StatusBadge } from '../../components/delivery/StatusBadge'
import { DeliveryMap } from '../../components/maps/DeliveryMap'
import { DELIVERY_NOTES_LABEL, formatJmdFromCents, formatKm, speedLabel, vehicleLabel } from '../../lib/deliveryUi'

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

  if (error) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-6 text-sm text-red-200">
        {error}
      </div>
    )
  }
  if (!job) return <p className="text-sm text-muted">Loading tracking…</p>

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/dashboard/local-delivery" className="inline-flex min-h-11 items-center text-sm font-semibold text-boss-gold">
        Back to local delivery
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{job.reference}</p>
          <h2 className="text-2xl font-black">Live tracking</h2>
        </div>
        <StatusBadge status={job.status} />
      </div>
      {job.status !== 'completed' && etaSeconds != null && (
        <p className="text-sm text-muted">About {Math.max(1, Math.round(etaSeconds / 60))} min remaining</p>
      )}
      <DeliveryMap
        className="h-80"
        pins={[
          { lat: job.pickup_lat, lng: job.pickup_lng, color: '#eab308', label: 'Pickup' },
          { lat: job.dropoff_lat, lng: job.dropoff_lng, color: '#22c55e', label: 'Drop-off' },
        ]}
        driver={driver}
      />
      <section className="rounded-2xl border border-border bg-card p-4">
        <DeliveryTimeline status={job.status} />
      </section>
      {job.pod_code && (
        <p className="rounded-xl border border-boss-gold/40 bg-boss-gold/10 px-4 py-3 font-bold">
          Share this proof-of-delivery code: {job.pod_code}
        </p>
      )}
      <section className="rounded-2xl border border-border bg-card p-4 text-sm">
        <h3 className="font-bold">Trip</h3>
        <p className="mt-2">{job.pickup_line}</p>
        <p className="text-muted">to {job.dropoff_line}</p>
        <p className="mt-2 text-muted">
          {formatKm(job.distance_meters)} · {vehicleLabel(job.recommended_vehicle)} · {speedLabel(job.delivery_speed)} ·{' '}
          {formatJmdFromCents(job.estimated_amount_cents)}
        </p>
        {(job.pickup_notes || job.dropoff_notes) && (
          <p className="mt-2">
            <span className="font-semibold">{DELIVERY_NOTES_LABEL}: </span>
            {job.pickup_notes || job.dropoff_notes}
          </p>
        )}
      </section>
      {job.driver && (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <p className="font-bold">Your driver</p>
          <p className="mt-1">{job.driver.first_name}</p>
          <p className="text-muted">
            {job.driver.org_name} · {job.driver.vehicle_color} {job.driver.vehicle_make} · {job.driver.plate_number}
          </p>
          <p className="text-muted">{job.driver.phone_masked}</p>
        </div>
      )}
    </div>
  )
}
