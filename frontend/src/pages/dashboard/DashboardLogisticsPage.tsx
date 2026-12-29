import { MapPin, Phone, Plus, Truck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import {
  cancelLogisticsJob,
  confirmLogisticsJobReceipt,
  fetchMyLogisticsJobs,
  updateLogisticsJobNotes,
} from '../../api/logisticsJobs'
import { LogisticsConfirmDialog } from '../../components/logistics/LogisticsConfirmDialog'
import { LogisticsEmptyState } from '../../components/logistics/LogisticsEmptyState'
import { LogisticsStatusBadge } from '../../components/logistics/LogisticsStatusBadge'
import { LogisticsTimeline } from '../../components/logistics/LogisticsTimeline'
import { Button } from '../../components/ui/Button'
import { IconBadge } from '../../components/ui/IconBadge'
import { Input } from '../../components/ui/Input'
import { LoadErrorBanner } from '../../components/ui/LoadErrorBanner'
import { PackageLoader } from '../../components/ui/PackageLoader'
import {
  formatLogisticsWhen,
  isActiveLogisticsJob,
  logisticsHandlerName,
  logisticsNextStep,
} from '../../lib/logisticsUi'
import { formatJmd } from '../../lib/money'
import type { LogisticsJob } from '../../types'

function JobCard({
  job,
  onCancel,
  onUpdated,
}: {
  job: LogisticsJob
  onCancel: (job: LogisticsJob) => void
  onUpdated: (job: LogisticsJob) => void
}) {
  const pickup = job.pickup_address
  const dropoff = job.dropoff_address
  const active = isActiveLogisticsJob(job)
  const awaitingReceipt = job.status === 'completed' && !job.customer_receipt_confirmed_at
  const handler = logisticsHandlerName(job)
  const [noteDraft, setNoteDraft] = useState(job.notes ?? '')
  const [noteOpen, setNoteOpen] = useState(false)
  const [noteSaving, setNoteSaving] = useState(false)
  const [noteError, setNoteError] = useState('')
  const [receiptConfirming, setReceiptConfirming] = useState(false)
  const [receiptError, setReceiptError] = useState('')

  async function handleSaveNote() {
    setNoteError('')
    setNoteSaving(true)
    try {
      onUpdated(await updateLogisticsJobNotes(job.id, noteDraft.trim()))
      setNoteOpen(false)
    } catch (err) {
      setNoteError(getErrorMessage(err))
    } finally {
      setNoteSaving(false)
    }
  }

  async function handleConfirmReceipt() {
    setReceiptError('')
    setReceiptConfirming(true)
    try {
      onUpdated(await confirmLogisticsJobReceipt(job.id))
    } catch (err) {
      setReceiptError(getErrorMessage(err))
    } finally {
      setReceiptConfirming(false)
    }
  }

  return (
    <article className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-boss-gold">{job.reference}</p>
          <h3 className="mt-1 text-base font-bold text-foreground">{job.item_description}</h3>
          <p className="mt-1 text-sm text-muted">
            {[job.vehicle_type_label, job.delivery_speed_label].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="text-right">
          <LogisticsStatusBadge job={job} />
          <p className="mt-2 text-sm font-bold tabular-nums">
            {job.fee_pending_quote ? 'Quote pending' : job.quoted_fee_jmd != null ? formatJmd(job.quoted_fee_jmd) : '—'}
          </p>
          <p className="text-xs text-muted">Requested {formatLogisticsWhen(job.requested_at)}</p>
        </div>
      </div>

      <p className="mt-4 text-sm text-foreground">{logisticsNextStep(job)}</p>
      <div className="mt-3">
        <LogisticsTimeline job={job} />
      </div>

      {handler && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-boss-gold/25 bg-boss-gold/5 p-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Your driver</p>
            <p className="text-sm font-semibold">{handler}</p>
          </div>
          {job.driver_contact_number && (
            <a
              href={`tel:${job.driver_contact_number}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-boss-gold"
            >
              <Phone className="h-4 w-4" aria-hidden />
              Call {job.driver_contact_number}
            </a>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-background/60 p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Pickup</p>
          <p className="mt-1 font-semibold">{pickup?.label ?? '—'}</p>
          <p className="mt-0.5 text-sm text-muted">{pickup?.formatted ?? '—'}</p>
        </div>
        <div className="rounded-xl bg-background/60 p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Drop-off</p>
          <p className="mt-1 font-semibold">{dropoff?.label ?? '—'}</p>
          <p className="mt-0.5 text-sm text-muted">{dropoff?.formatted ?? '—'}</p>
        </div>
      </div>

      {active && (
        <div className="mt-4">
          <button
            type="button"
            className="min-h-11 text-sm font-semibold text-boss-gold"
            onClick={() => setNoteOpen((open) => !open)}
            aria-expanded={noteOpen}
          >
            {job.notes ? 'Edit delivery note' : 'Add a delivery note'}
          </button>
          {noteOpen && (
            <div className="mt-2 space-y-2">
              <Input
                id={`note-${job.id}`}
                label="Note for the driver"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Gate code, call on arrival…"
                className="text-base"
              />
              {noteError && <p className="text-sm text-red-400">{noteError}</p>}
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={noteSaving || !noteDraft.trim() || noteDraft.trim() === (job.notes ?? '').trim()}
                onClick={handleSaveNote}
              >
                {noteSaving ? 'Saving…' : 'Save note'}
              </Button>
            </div>
          )}
        </div>
      )}

      {!active && job.notes && <p className="mt-3 text-sm text-muted">Note: {job.notes}</p>}

      {awaitingReceipt && (
        <div className="mt-4 rounded-xl border border-boss-green/40 bg-boss-green/5 p-4">
          <p className="font-semibold">Did you receive this item?</p>
          <p className="mt-1 text-sm text-muted">Confirming closes the delivery for you and the driver.</p>
          {receiptError && <p className="mt-2 text-sm text-red-400">{receiptError}</p>}
          <Button type="button" className="mt-3 min-h-11" disabled={receiptConfirming} onClick={handleConfirmReceipt}>
            {receiptConfirming ? 'Confirming…' : 'Yes, I received it'}
          </Button>
        </div>
      )}

      {job.status === 'pending' && (
        <div className="mt-4">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => onCancel(job)}>
            Cancel request
          </Button>
        </div>
      )}
    </article>
  )
}

export function DashboardLogisticsPage() {
  const location = useLocation()
  const booked = Boolean(location.state && typeof location.state === 'object' && 'booked' in location.state)
  const [jobs, setJobs] = useState<LogisticsJob[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cancelJob, setCancelJob] = useState<LogisticsJob | null>(null)
  const [cancelling, setCancelling] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setJobs(await fetchMyLogisticsJobs())
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const { activeJobs, historyJobs } = useMemo(() => {
    return {
      activeJobs: jobs.filter(isActiveLogisticsJob),
      historyJobs: jobs.filter((job) => !isActiveLogisticsJob(job)),
    }
  }, [jobs])

  async function handleCancel() {
    if (!cancelJob) return
    setCancelling(true)
    try {
      await cancelLogisticsJob(cancelJob.id)
      setCancelJob(null)
      await load()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setCancelling(false)
    }
  }

  function handleJobUpdated(updated: LogisticsJob) {
    setJobs((current) => current.map((job) => (job.id === updated.id ? updated : job)))
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <IconBadge icon={Truck} size="sm" tone="gold" />
          <div>
            <h1 className="text-xl font-black tracking-tight">Local delivery</h1>
            <p className="mt-1 text-sm text-muted">Book islandwide pickup and follow every step until it arrives.</p>
          </div>
        </div>
        <Link
          to="/dashboard/logistics/book"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-boss-gold px-4 text-sm font-semibold text-black"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Book delivery
        </Link>
      </div>

      {booked && (
        <p className="rounded-xl border border-boss-green/30 bg-boss-green/10 px-4 py-3 text-sm" role="status">
          Delivery booked. We’ll assign a driver and update this page as it moves.
        </p>
      )}

      <div className="rounded-2xl border border-border bg-card/50 p-4 text-sm text-muted">
        <p className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-boss-gold" aria-hidden />
          <span>
            Use this for items moving between Jamaican addresses. For US packages already at our warehouse, request home
            delivery from{' '}
            <Link to="/dashboard/packages" className="font-semibold text-boss-gold hover:underline">
              Packages
            </Link>
            .
          </span>
        </p>
      </div>

      <LoadErrorBanner message={error} onRetry={load} />

      {loading ? (
        <PackageLoader label="Loading your deliveries" />
      ) : (
        <>
          <section className="space-y-4" aria-labelledby="active-deliveries">
            <h2 id="active-deliveries" className="text-sm font-bold uppercase tracking-wider text-muted">
              Active
            </h2>
            {activeJobs.length === 0 ? (
              <LogisticsEmptyState
                icon={Truck}
                title="No active deliveries"
                description="Book a pickup when you need something moved across Jamaica. You’ll track the driver from this page."
                action={
                  <Link
                    to="/dashboard/logistics/book"
                    className="inline-flex min-h-11 items-center rounded-lg bg-boss-gold px-4 text-sm font-semibold text-black"
                  >
                    Book your first delivery
                  </Link>
                }
              />
            ) : (
              activeJobs.map((job) => (
                <JobCard key={`${job.id}-${job.notes ?? ''}`} job={job} onCancel={setCancelJob} onUpdated={handleJobUpdated} />
              ))
            )}
          </section>

          {historyJobs.length > 0 && (
            <section className="space-y-4" aria-labelledby="delivery-history">
              <h2 id="delivery-history" className="text-sm font-bold uppercase tracking-wider text-muted">
                History
              </h2>
              {historyJobs.map((job) => (
                <JobCard key={`${job.id}-${job.notes ?? ''}`} job={job} onCancel={setCancelJob} onUpdated={handleJobUpdated} />
              ))}
            </section>
          )}
        </>
      )}

      <LogisticsConfirmDialog
        open={Boolean(cancelJob)}
        title="Cancel this delivery?"
        description={
          cancelJob
            ? `${cancelJob.reference} will be cancelled. You can book again if you still need the pickup.`
            : ''
        }
        confirmLabel="Cancel delivery"
        cancelLabel="Keep request"
        tone="danger"
        busy={cancelling}
        onConfirm={handleCancel}
        onClose={() => setCancelJob(null)}
      />
    </div>
  )
}
