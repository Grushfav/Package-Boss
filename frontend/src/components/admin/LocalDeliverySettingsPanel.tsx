import { Bike } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchLocalDeliverySettings,
  updateLocalDeliverySettings,
} from '../../api/admin'
import { fetchAdminDeliveries, type DeliveryJob } from '../../api/deliveries'
import { getErrorMessage } from '../../api/client'

export function LocalDeliverySettingsPanel() {
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [jobs, setJobs] = useState<DeliveryJob[]>([])

  useEffect(() => {
    Promise.all([fetchLocalDeliverySettings(), fetchAdminDeliveries()])
      .then(([settings, deliveries]) => {
        setEnabled(settings.local_delivery_enabled)
        setJobs(deliveries.filter((job) => !['completed', 'cancelled'].includes(job.status)).slice(0, 8))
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
    <div className="mb-6 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-boss-gold/15 text-boss-gold">
            <Bike className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <div>
            <h2 className="font-bold uppercase tracking-wide">Local delivery</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Turn booking on or off. Fees, KYB, and live dispatch now live on the dispatch control page.
            </p>
            <Link to="/admin/dispatch" className="mt-2 inline-block text-sm font-semibold text-boss-gold">
              Open dispatch control →
            </Link>
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-3">
          <span className="text-sm font-semibold">{enabled ? 'On' : 'Off'}</span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            disabled={loading || saving}
            onClick={() => void handleToggle()}
            className={`relative h-7 w-12 rounded-full transition-colors disabled:opacity-50 ${
              enabled ? 'bg-boss-green' : 'bg-border'
            }`}
          >
            <span
              className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                enabled ? 'left-5' : 'left-0.5'
              }`}
            />
          </button>
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      {!loading && jobs.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-border pt-4">
          {jobs.map((job) => (
            <li key={job.id} className="text-sm">
              <span className="font-semibold">{job.reference}</span>
              <span className="text-muted">
                {' '}
                · {job.status.replaceAll('_', ' ')} · {job.dropoff_line}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
