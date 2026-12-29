import { Bike, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { getErrorMessage } from '../api/client'
import {
  assignAdminLogisticsClerk,
  fetchAdminLogisticsJobs,
  fetchClerks,
  rejectAdminLogisticsJob,
} from '../api/admin'
import {
  completeStaffLogisticsJob,
  markStaffLogisticsInTransit,
  markStaffLogisticsPickedUp,
} from '../api/logisticsJobs'
import { KpiCard } from '../components/admin/KpiCard'
import { LogisticsEmptyState } from '../components/logistics/LogisticsEmptyState'
import { LogisticsStatusBadge } from '../components/logistics/LogisticsStatusBadge'
import { Button } from '../components/ui/Button'
import { IconBadge } from '../components/ui/IconBadge'
import { Input } from '../components/ui/Input'
import { LoadErrorBanner } from '../components/ui/LoadErrorBanner'
import { PackageLoader } from '../components/ui/PackageLoader'
import { clerkNextActionLabel, formatLogisticsWhen, logisticsHandlerName } from '../lib/logisticsUi'
import { formatJmd } from '../lib/money'
import type { LogisticsJob, User } from '../types'
import { CheckCircle2, Clock3, Truck, UserPlus } from 'lucide-react'

type StatusFilter = 'active' | 'pending' | 'all' | 'history' | 'rejected'

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'pending', label: 'Needs assignment' },
  { id: 'history', label: 'Closed' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All' },
]

export function AdminLocalDeliveryPage() {
  const [jobs, setJobs] = useState<LogisticsJob[]>([])
  const [allJobs, setAllJobs] = useState<LogisticsJob[]>([])
  const [clerks, setClerks] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [search, setSearch] = useState('')
  const [actionId, setActionId] = useState<string | null>(null)
  const [assignJob, setAssignJob] = useState<LogisticsJob | null>(null)
  const [selectedClerkId, setSelectedClerkId] = useState('')
  const [assignError, setAssignError] = useState('')
  const [rejectJob, setRejectJob] = useState<LogisticsJob | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectError, setRejectError] = useState('')

  const activeClerks = useMemo(
    () => clerks.filter((clerk) => clerk.is_active !== false && clerk.contact_number),
    [clerks],
  )

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [jobList, overviewJobs, clerkList] = await Promise.all([
        fetchAdminLogisticsJobs(statusFilter),
        fetchAdminLogisticsJobs('all'),
        fetchClerks(),
      ])
      setJobs(jobList)
      setAllJobs(overviewJobs)
      setClerks(clerkList)
    } catch (err) {
      setError(getErrorMessage(err))
      setJobs([])
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase()
    const source = jobs
    if (!q) return source
    return source.filter((job) =>
      [
        job.reference,
        job.customer_name,
        job.shipping_id,
        job.item_description,
        job.notes,
        job.assigned_clerk_name,
        job.driver_name,
        job.pickup_address?.formatted,
        job.dropoff_address?.formatted,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    )
  }, [jobs, search])

  const kpis = useMemo(() => {
    const pending = allJobs.filter((job) => job.status === 'pending' && !job.assigned_clerk_id).length
    const out = allJobs.filter((job) => job.status === 'picked_up' || job.status === 'in_transit').length
    const awaiting = allJobs.filter((job) => job.status === 'completed' && !job.customer_receipt_confirmed_at).length
    const rejected = allJobs.filter((job) => job.status === 'rejected').length
    return { pending, out, awaiting, rejected }
  }, [allJobs])

  async function runAction(jobId: string, action: () => Promise<LogisticsJob>) {
    setActionId(jobId)
    setError('')
    try {
      await action()
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setActionId(null)
    }
  }

  function nextStaffAction(job: LogisticsJob) {
    if (job.status === 'pending' && job.assigned_clerk_id) {
      return () => markStaffLogisticsPickedUp(job.id)
    }
    if (job.status === 'picked_up') return () => markStaffLogisticsInTransit(job.id)
    if (job.status === 'in_transit') return () => completeStaffLogisticsJob(job.id)
    return null
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">
      <div className="mb-6 flex items-start gap-3">
        <IconBadge icon={Bike} tone="gold" />
        <div>
          <h1 className="text-2xl font-black tracking-tight">Local delivery</h1>
          <p className="mt-1 text-sm text-muted">Assign clerks, watch live jobs, and close exceptions.</p>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={UserPlus} label="Needs assignment" value={kpis.pending} detail="Pending with no clerk" tone="gold" />
        <KpiCard icon={Truck} label="Out for delivery" value={kpis.out} detail="Picked up or in transit" />
        <KpiCard icon={CheckCircle2} label="Awaiting receipt" value={kpis.awaiting} detail="Delivered, customer to confirm" tone="success" />
        <KpiCard icon={Clock3} label="Rejected" value={kpis.rejected} detail="Declined requests" />
      </div>

      <div className="mb-4 space-y-3">
        <label className="relative block">
          <span className="sr-only">Search local deliveries</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search reference, customer, clerk, or address"
            className="min-h-11 w-full rounded-xl border border-border bg-input py-2.5 pl-10 pr-4 text-base outline-none focus:border-boss-gold focus:ring-2 focus:ring-boss-gold"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter local deliveries">
          {FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === filter.id}
              onClick={() => setStatusFilter(filter.id)}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold ${
                statusFilter === filter.id ? 'bg-boss-gold text-black' : 'border border-border text-muted'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      <LoadErrorBanner message={error} onRetry={loadAll} />

      {loading ? (
        <PackageLoader label="Loading local deliveries" />
      ) : filteredJobs.length === 0 ? (
        <LogisticsEmptyState
          icon={Bike}
          title="No requests in this view"
          description="New customer bookings appear here so you can assign a clerk or decline the job."
        />
      ) : (
        <div className="space-y-3">
          {filteredJobs.map((job) => {
            const handler = logisticsHandlerName(job)
            const action = nextStaffAction(job)
            const actionLabel = clerkNextActionLabel(job)
            return (
              <article key={job.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-boss-gold">{job.reference}</p>
                    <h2 className="mt-1 text-base font-bold">{job.item_description}</h2>
                    <p className="text-sm text-muted">
                      {job.customer_name ?? 'Customer'}
                      {job.shipping_id ? ` · ${job.shipping_id}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <LogisticsStatusBadge job={job} />
                    <p className="mt-2 text-sm font-bold tabular-nums">
                      {job.fee_pending_quote ? 'Quote pending' : job.quoted_fee_jmd != null ? formatJmd(job.quoted_fee_jmd) : '—'}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">Pickup</p>
                    <p className="mt-1 text-sm font-semibold">{job.pickup_address?.label ?? '—'}</p>
                    <p className="text-sm text-muted">{job.pickup_address?.formatted ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">Drop-off</p>
                    <p className="mt-1 text-sm font-semibold">{job.dropoff_address?.label ?? '—'}</p>
                    <p className="text-sm text-muted">{job.dropoff_address?.formatted ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">Handler</p>
                    <p className="mt-1 text-sm font-semibold">{handler ?? 'Unassigned'}</p>
                    <p className="text-sm text-muted">
                      {[job.vehicle_type_label, job.delivery_speed_label, job.payment_method_label].filter(Boolean).join(' · ')}
                    </p>
                    <p className="mt-1 text-xs text-muted">Requested {formatLogisticsWhen(job.requested_at)}</p>
                  </div>
                </div>

                {job.notes && <p className="mt-3 text-sm text-muted">Note: {job.notes}</p>}
                {job.status === 'rejected' && job.rejection_reason && (
                  <p className="mt-3 text-sm text-red-400">Reason: {job.rejection_reason}</p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  {job.status === 'pending' && (
                    <>
                      <Button
                        type="button"
                        className="min-h-11"
                        onClick={() => {
                          setAssignError('')
                          setSelectedClerkId(job.assigned_clerk_id ?? '')
                          setAssignJob(job)
                        }}
                      >
                        {job.assigned_clerk_id ? 'Reassign clerk' : 'Assign clerk'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={() => {
                          setRejectError('')
                          setRejectReason('')
                          setRejectJob(job)
                        }}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                  {action && actionLabel && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={actionId === job.id}
                      onClick={() => runAction(job.id, action)}
                    >
                      {actionId === job.id ? 'Updating…' : actionLabel}
                    </Button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {assignJob && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
          <div role="dialog" aria-modal="true" aria-labelledby="assign-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <h2 id="assign-title" className="text-base font-bold">
              Assign a clerk
            </h2>
            <p className="mt-1 text-sm text-muted">
              {assignJob.reference}: the customer will see this clerk’s name and phone number.
            </p>
            <label htmlFor="assign-clerk" className="mt-4 block text-xs font-medium uppercase tracking-wider text-muted">
              Clerk
            </label>
            <select
              id="assign-clerk"
              value={selectedClerkId}
              onChange={(event) => setSelectedClerkId(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-border bg-input px-3 text-base"
            >
              <option value="">Select a clerk…</option>
              {activeClerks.map((clerk) => (
                <option key={clerk.id} value={clerk.id}>
                  {clerk.first_name} {clerk.last_name}
                  {clerk.contact_number ? ` · ${clerk.contact_number}` : ''}
                </option>
              ))}
            </select>
            {activeClerks.length === 0 && (
              <p className="mt-2 text-sm text-muted">No active clerks with contact numbers. Add one under Clerks first.</p>
            )}
            {assignError && <p className="mt-2 text-sm text-red-400">{assignError}</p>}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setAssignJob(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                className="min-h-11"
                disabled={!selectedClerkId || actionId === assignJob.id}
                onClick={async () => {
                  setAssignError('')
                  setActionId(assignJob.id)
                  try {
                    await assignAdminLogisticsClerk(assignJob.id, selectedClerkId)
                    setAssignJob(null)
                    await loadAll()
                  } catch (err) {
                    setAssignError(getErrorMessage(err))
                  } finally {
                    setActionId(null)
                  }
                }}
              >
                {actionId === assignJob.id ? 'Saving…' : 'Assign clerk'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {rejectJob && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
          <div role="dialog" aria-modal="true" aria-labelledby="reject-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <h2 id="reject-title" className="text-base font-bold">
              Reject {rejectJob.reference}?
            </h2>
            <p className="mt-1 text-sm text-muted">The customer will see this request as declined. This cannot be undone.</p>
            <div className="mt-4">
              <Input
                id="reject-reason"
                label="Reason (optional)"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="Out of service area, unavailable today…"
                className="text-base"
              />
              {rejectError && <p className="mt-2 text-sm text-red-400">{rejectError}</p>}
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setRejectJob(null)}>
                Keep request
              </Button>
              <Button
                type="button"
                className="min-h-11 !bg-red-600 !text-white hover:!bg-red-500"
                disabled={actionId === rejectJob.id}
                onClick={async () => {
                  setRejectError('')
                  setActionId(rejectJob.id)
                  try {
                    await rejectAdminLogisticsJob(rejectJob.id, rejectReason)
                    setRejectJob(null)
                    await loadAll()
                  } catch (err) {
                    setRejectError(getErrorMessage(err))
                  } finally {
                    setActionId(null)
                  }
                }}
              >
                {actionId === rejectJob.id ? 'Rejecting…' : 'Reject request'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
