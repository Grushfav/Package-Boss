import { Bike } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchLocalDeliverySettings, updateLocalDeliverySettings } from '../../api/admin'
import { fetchAdminDeliveries, fetchAdminDeliveryMetrics, type DeliveryJob } from '../../api/deliveries'
import { getErrorMessage } from '../../api/client'
import { StatusBadge } from '../delivery/StatusBadge'
import { formatJmdFromCents, isSlaBreached } from '../../lib/deliveryUi'

export function LocalDeliverySettingsPanel() {
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [metrics, setMetrics] = useState({ open_jobs: 0, pending_dispatch: 0, sla_alerts: 0, photo_review: 0 })

  useEffect(() => {
    Promise.all([fetchLocalDeliverySettings(), fetchAdminDeliveries(), fetchAdminDeliveryMetrics()])
      .then(([settings, deliveries, nextMetrics]) => {
        setEnabled(settings.local_delivery_enabled)
        setJobs(deliveries.filter((job) => !['completed', 'cancelled'].includes(job.status)).slice(0, 6))
        setMetrics(nextMetrics)
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  async function handleToggle() {
    const next = !enabled
    setSaving(true)
    setError('')
    try {
      const settings = await updateLocalDeliverySettings(next)
      setEnabled(settings.local_delivery_enabled)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-boss-gold/15 text-boss-gold">
            <Bike className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <div>
            <h2 className="text-lg font-black">Local delivery</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Customers can book Jamaica pickups and drop-offs. Pricing, driver review, and live jobs are on Dispatch.
            </p>
            <Link to="/admin/dispatch" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-boss-gold">
              Open dispatch
            </Link>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">{enabled ? 'Booking on' : 'Booking off'}</span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Local delivery booking"
            disabled={loading || saving}
            onClick={() => void handleToggle()}
            className={`relative h-8 w-14 rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-boss-green' : 'bg-border'}`}
          >
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-transform ${enabled ? 'left-7' : 'left-1'}`} />
          </button>
        </div>
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {!loading && (
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ['Open', metrics.open_jobs],
            ['Waiting', metrics.pending_dispatch],
            ['SLA breached', metrics.sla_alerts],
            ['Photo review', metrics.photo_review],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-xl border border-border px-3 py-2">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-lg font-black">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!loading && jobs.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-border pt-4">
          {jobs.map((job) => (
            <li key={job.id} className="rounded-xl border border-border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{job.reference}</span>
                <StatusBadge status={job.status} />
                <span>{formatJmdFromCents(job.estimated_amount_cents)}</span>
              </div>
              <p className="mt-1 text-muted">{job.dropoff_line}</p>
              {isSlaBreached(job) && <p className="mt-1 text-xs font-semibold text-red-300">SLA breached</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
