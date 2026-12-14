import { Bike } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  advanceAdminLocalDelivery,
  fetchLocalDeliverySettings,
  fetchOpenLocalDeliveries,
  nextLocalDeliveryStatus,
  updateLocalDeliverySettings,
  type AdminLocalDelivery,
} from '../../api/admin'
import { getErrorMessage } from '../../api/client'

export function LocalDeliverySettingsPanel() {
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [jobs, setJobs] = useState<AdminLocalDelivery[]>([])
  const [movingId, setMovingId] = useState('')

  useEffect(() => {
    Promise.all([fetchLocalDeliverySettings(), fetchOpenLocalDeliveries()])
      .then(([settings, deliveries]) => {
        setEnabled(settings.local_delivery_enabled)
        setJobs(deliveries)
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  async function moveJob(job: AdminLocalDelivery) {
    const next = nextLocalDeliveryStatus(job.status)
    if (!next) return
    setMovingId(job.id)
    setError('')
    try {
      await advanceAdminLocalDelivery(job.id, next)
      setJobs(await fetchOpenLocalDeliveries())
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setMovingId('')
    }
  }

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
              When this is off, customers no longer see Start Local Delivery and new requests are
              rejected. Requests already paid for stay on their accounts.
            </p>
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
          {jobs.map((job) => {
            const next = nextLocalDeliveryStatus(job.status)
            return (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-semibold">{job.reference}</span>
                  <span className="text-muted"> · {job.status.replaceAll('_', ' ')} · {job.dropoff_line}</span>
                </span>
                {next && (
                  <button
                    type="button"
                    disabled={movingId === job.id}
                    onClick={() => void moveJob(job)}
                    className="rounded-full bg-boss-gold px-3 py-1.5 text-xs font-bold text-black disabled:opacity-60"
                  >
                    Mark {next.replaceAll('_', ' ')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
