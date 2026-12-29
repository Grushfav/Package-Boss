import { Bike, Phone, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { getErrorMessage } from '../api/client'
import {
  completeStaffLogisticsJob,
  fetchMyStaffLogisticsJobs,
  markStaffLogisticsInTransit,
  markStaffLogisticsPickedUp,
} from '../api/logisticsJobs'
import { LogisticsEmptyState } from '../components/logistics/LogisticsEmptyState'
import { LogisticsStatusBadge } from '../components/logistics/LogisticsStatusBadge'
import { Button } from '../components/ui/Button'
import { IconBadge } from '../components/ui/IconBadge'
import { LoadErrorBanner } from '../components/ui/LoadErrorBanner'
import { PackageLoader } from '../components/ui/PackageLoader'
import { clerkNextActionLabel, formatLogisticsWhen } from '../lib/logisticsUi'
import { formatJmd } from '../lib/money'
import type { LogisticsJob } from '../types'

type StatusFilter = 'active' | 'pending' | 'all' | 'history'

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'pending', label: 'To pick up' },
  { id: 'history', label: 'History' },
  { id: 'all', label: 'All' },
]

function AddressBlock({
  title,
  address,
}: {
  title: string
  address?: LogisticsJob['pickup_address']
}) {
  if (!address) return <p className="text-sm text-muted">{title}: —</p>
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</p>
      <p className="mt-1 text-sm font-semibold">{address.label}</p>
      <p className="text-sm text-muted">{address.formatted}</p>
      {address.contact_number && (
        <a href={`tel:${address.contact_number}`} className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-boss-gold">
          <Phone className="h-3.5 w-3.5" aria-hidden />
          {address.contact_number}
        </a>
      )}
    </div>
  )
}

export function ClerkLocalDeliveryPage() {
  const [jobs, setJobs] = useState<LogisticsJob[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [search, setSearch] = useState('')
  const [actionId, setActionId] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setJobs(await fetchMyStaffLogisticsJobs(statusFilter))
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
    if (!q) return jobs
    return jobs.filter((job) =>
      [job.reference, job.customer_name, job.shipping_id, job.item_description, job.notes, job.pickup_address?.formatted, job.dropoff_address?.formatted]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    )
  }, [jobs, search])

  async function runAction(job: LogisticsJob) {
    setActionId(job.id)
    setError('')
    try {
      if (job.status === 'pending') await markStaffLogisticsPickedUp(job.id)
      else if (job.status === 'picked_up') await markStaffLogisticsInTransit(job.id)
      else if (job.status === 'in_transit') await completeStaffLogisticsJob(job.id)
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setActionId(null)
    }
  }

  return (
    <div className="px-4 py-6 md:px-8">
      <div className="mb-6 flex items-start gap-3">
        <IconBadge icon={Bike} tone="gold" />
        <div>
          <h1 className="text-2xl font-black tracking-tight">My local deliveries</h1>
          <p className="mt-1 text-sm text-muted">Jobs assigned to you. Update status as you pick up and deliver.</p>
        </div>
      </div>

      <div className="mb-4 space-y-3">
        <label className="relative block">
          <span className="sr-only">Search assigned deliveries</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search reference, customer, or address"
            className="min-h-11 w-full rounded-xl border border-border bg-input py-2.5 pl-10 pr-4 text-base outline-none focus:border-boss-gold focus:ring-2 focus:ring-boss-gold"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter deliveries">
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
          <span className="self-center text-sm text-muted">
            {filteredJobs.length} job{filteredJobs.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      <LoadErrorBanner message={error} onRetry={loadAll} />

      {loading ? (
        <PackageLoader label="Loading assigned deliveries" />
      ) : filteredJobs.length === 0 ? (
        <LogisticsEmptyState
          icon={Bike}
          title="No deliveries in this view"
          description="When an admin assigns a local delivery to you, it appears here with the next action ready."
        />
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {filteredJobs.map((job) => {
              const action = clerkNextActionLabel(job)
              return (
                <article key={job.id} className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-boss-gold">{job.reference}</p>
                      <p className="mt-1 font-semibold">{job.customer_name ?? 'Customer'}</p>
                      <p className="text-sm text-muted">{job.item_description}</p>
                    </div>
                    <LogisticsStatusBadge job={job} />
                  </div>
                  <div className="mt-4 grid gap-3">
                    <AddressBlock title="Pickup" address={job.pickup_address} />
                    <AddressBlock title="Drop-off" address={job.dropoff_address} />
                  </div>
                  {job.notes && <p className="mt-3 text-sm text-muted">Note: {job.notes}</p>}
                  <p className="mt-3 text-sm font-semibold">
                    {job.fee_pending_quote ? 'Quote pending' : job.quoted_fee_jmd != null ? formatJmd(job.quoted_fee_jmd) : '—'}
                    {job.payment_method_label ? ` · ${job.payment_method_label}` : ''}
                  </p>
                  {action && (
                    <Button
                      type="button"
                      className="mt-4 min-h-11"
                      fullWidth
                      disabled={actionId === job.id}
                      onClick={() => runAction(job)}
                    >
                      {actionId === job.id ? 'Updating…' : action}
                    </Button>
                  )}
                </article>
              )
            })}
          </div>

          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-card md:block">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                  <th className="px-4 py-3 font-semibold">Job</th>
                  <th className="px-4 py-3 font-semibold">Route</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Fee</th>
                  <th className="px-4 py-3 text-right font-semibold">Next action</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.map((job) => {
                  const action = clerkNextActionLabel(job)
                  return (
                    <tr key={job.id} className="border-b border-border align-top last:border-b-0">
                      <td className="px-4 py-4">
                        <p className="font-mono text-xs text-boss-gold">{job.reference}</p>
                        <p className="mt-1 font-semibold">{job.customer_name ?? '—'}</p>
                        <p className="text-xs text-muted">{job.shipping_id}</p>
                        <p className="mt-1 text-sm">{job.item_description}</p>
                        {job.notes && <p className="mt-1 text-xs text-muted">{job.notes}</p>}
                      </td>
                      <td className="px-4 py-4">
                        <AddressBlock title="Pickup" address={job.pickup_address} />
                        <div className="mt-3">
                          <AddressBlock title="Drop-off" address={job.dropoff_address} />
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <LogisticsStatusBadge job={job} />
                        <p className="mt-2 text-xs text-muted">Requested {formatLogisticsWhen(job.requested_at)}</p>
                      </td>
                      <td className="px-4 py-4 font-semibold tabular-nums">
                        {job.fee_pending_quote ? 'Quote pending' : job.quoted_fee_jmd != null ? formatJmd(job.quoted_fee_jmd) : '—'}
                      </td>
                      <td className="px-4 py-4 text-right">
                        {action ? (
                          <Button
                            type="button"
                            className="min-h-11"
                            disabled={actionId === job.id}
                            onClick={() => runAction(job)}
                          >
                            {actionId === job.id ? 'Updating…' : action}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted">No action</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
