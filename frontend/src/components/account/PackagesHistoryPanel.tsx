import { Calendar, Package as PackageIcon, Plane, Shield, Truck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { cancelDeliveryRequest } from '../../api/deliveryRequests'
import { getErrorMessage } from '../../api/client'
import { fetchMyPackagePage } from '../../api/packages'
import {
  formatPackageCost,
  formatPackageWeight,
  packageCanUploadInvoice,
  packageEligibleForDeliveryRequest,
  packageNeedsInvoiceUpload,
} from '../../lib/packageBilling'
import { useCustomerData } from '../../context/CustomerDataContext'
import { formatJmd } from '../../lib/money'
import { isCustomerBillVisible } from '../../lib/packageStatuses'
import { PICKUP_HOURS_SHORT, PICKUP_LOCATION_LABEL, pendingFulfillmentBadge } from '../../lib/pickupLocation'
import { RequestDeliveryModal } from './RequestDeliveryModal'
import { ShippingHelpButton } from './ShippingHelpButton'
import { Button } from '../ui/Button'
import { LoadErrorBanner } from '../ui/LoadErrorBanner'
import type { Package } from '../../types'

const ACTIVE_PAGE_SIZE = 10
const COMPLETED_PAGE_SIZE = 5

function totalPagesFor(count: number, pageSize: number) {
  return Math.max(1, Math.ceil(count / pageSize))
}

function packageTotalDisplay(pkg: Package): string | null {
  if (!isCustomerBillVisible(pkg.status)) return null
  if (pkg.billing_status !== 'ready' && pkg.billing_status !== 'paid') return null
  return formatPackageCost(pkg, { customer: true }) ?? formatJmd(pkg.total_due_jmd)
}

type PackageFilter = 'all' | 'received' | 'customs' | 'in_transit' | 'ready'

function cardMeta(pkg: Package) {
  const parts: string[] = []
  if (pkg.carrier_tracking) parts.push(pkg.carrier_tracking)
  if (pkg.item_description) parts.push(pkg.item_description)
  const shipper = pkg.shipper_label || pkg.shipper
  if (shipper) parts.push(shipper)
  const weight = formatPackageWeight(pkg)
  if (weight !== '—') parts.push(weight)
  return parts
}

function statusPill(status: string) {
  if (status === 'ready_for_pickup') return 'bg-boss-gold/20 text-boss-gold'
  if (status === 'in_transit') return 'bg-sky-500/15 text-sky-300'
  if (status === 'delivered') return 'bg-emerald-500/15 text-emerald-400'
  if (status === 'customs') return 'bg-amber-500/15 text-amber-300'
  return 'bg-white/10 text-white/80'
}

function PackageCard({
  pkg,
  position,
  showSelection,
  selected,
  canSelect,
  onToggle,
  onSchedule,
  onCancelDelivery,
  cancellingId,
}: {
  pkg: Package
  position: number
  showSelection: boolean
  selected: boolean
  canSelect: boolean
  onToggle: (id: string) => void
  onSchedule: (pkg: Package) => void
  onCancelDelivery: (requestId: string) => void
  cancellingId: string | null
}) {
  const totalDue = packageTotalDisplay(pkg)

  const actions = (
    <>
      {packageCanUploadInvoice(pkg) && (
        <Link
          to={`/packages/${pkg.id}/upload-invoice`}
          className={
            packageNeedsInvoiceUpload(pkg)
              ? 'rounded-lg bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
              : 'rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground hover:border-boss-gold/40 hover:text-boss-gold'
          }
        >
          Upload invoice
        </Link>
      )}
      {pkg.pending_delivery_request?.status === 'pending' && (
        <button
          type="button"
          onClick={() => onCancelDelivery(pkg.pending_delivery_request!.id)}
          disabled={cancellingId === pkg.pending_delivery_request.id}
          className="rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground hover:border-red-400/40 hover:text-red-600"
        >
          {cancellingId === pkg.pending_delivery_request.id ? 'Cancelling…' : 'Cancel request'}
        </button>
      )}
      {pkg.invoice_status === 'received' && pkg.invoice_url && (
        <a
          href={pkg.invoice_url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground hover:border-boss-gold/40 hover:text-boss-gold"
        >
          View invoice
        </a>
      )}
    </>
  )

  const billVisible = isCustomerBillVisible(pkg.status)
  const canSchedule = packageEligibleForDeliveryRequest(pkg)

  return (
    <article className="rounded-xl border border-boss-gold/35 bg-card px-3 py-2">
      <div className="flex items-center gap-3">
        <span
          className="w-6 shrink-0 text-center text-sm font-black tabular-nums text-boss-gold"
          aria-label={`Package ${position}`}
        >
          {position}
        </span>
        {showSelection && canSelect && (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggle(pkg.id)}
            aria-label={`Select ${pkg.tracking_number}`}
            className="rounded border-border"
          />
        )}
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-black">
        <img src="/Packebox.png" alt="" className="h-9 w-9 object-contain" />
      </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate font-mono text-sm font-black tracking-tight">{pkg.tracking_number}</p>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${statusPill(pkg.status)}`}>
              {pkg.status_label}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-muted">
            {cardMeta(pkg).map((part, index) => (
              <span key={`${part}-${index}`}>
                {index > 0 ? ' · ' : ''}
                <span className={part === pkg.carrier_tracking ? 'font-mono text-foreground' : undefined}>
                  {part}
                </span>
              </span>
            ))}
          </p>
        </div>
        {totalDue && (
          <p className="ml-auto shrink-0 text-sm font-black text-boss-gold">
            {totalDue}
            {pkg.billing_status === 'paid' && (
              <span className="ml-1 text-[10px] font-semibold text-boss-green">Paid</span>
            )}
          </p>
        )}
        <div className="flex shrink-0 flex-col items-stretch gap-1.5">
          {billVisible && (
            <Link
              to={`/dashboard/packages/${pkg.id}/bill`}
              className="rounded-full bg-boss-gold px-3 py-1.5 text-center text-xs font-bold text-black"
            >
              View details
            </Link>
          )}
          {canSchedule && (
            <button
              type="button"
              onClick={() => onSchedule(pkg)}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border bg-foreground/5 px-3 py-1.5 text-xs font-semibold"
            >
              <Calendar className="h-3.5 w-3.5" />
              Deliver to me
            </button>
          )}
        </div>
      </div>
      {(pkg.pending_delivery_request || packageCanUploadInvoice(pkg) || pkg.invoice_url) && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
          {pkg.pending_delivery_request && (
            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
              {pendingFulfillmentBadge(pkg.pending_delivery_request)}
            </span>
          )}
          {actions}
        </div>
      )}
    </article>
  )
}

function PackagePagination({
  page,
  pageSize,
  totalPages,
  totalItems,
  loading,
  onPageChange,
}: {
  page: number
  pageSize: number
  totalPages: number
  totalItems: number
  loading?: boolean
  onPageChange: (page: number) => void
}) {
  if (totalItems <= pageSize) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, totalItems)

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted">
        {from}–{to} of {totalItems}
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="!text-xs"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          className="!text-xs"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

type PackageCardsProps = {
  packages: Package[]
  page: number
  pageSize: number
  totalItems: number
  loading?: boolean
  onPageChange: (page: number) => void
  showSelection: boolean
  selectedIds: string[]
  onTogglePackage: (pkg: Package) => void
  onToggleAllEligible: () => void
  onSchedule: (pkg: Package) => void
  onCancelDelivery: (requestId: string) => void
  cancellingId: string | null
}

function PackageCards({
  packages,
  page,
  pageSize,
  totalItems,
  loading,
  onPageChange,
  showSelection,
  selectedIds,
  onTogglePackage,
  onToggleAllEligible,
  onSchedule,
  onCancelDelivery,
  cancellingId,
}: PackageCardsProps) {
  const totalPages = totalPagesFor(totalItems, pageSize)
  const pageEligible = packages.filter(packageEligibleForDeliveryRequest)
  const allPageEligibleSelected =
    pageEligible.length > 0 && pageEligible.every((pkg) => selectedIds.includes(pkg.id))

  return (
    <div>
      {showSelection && pageEligible.length > 0 && (
        <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={allPageEligibleSelected}
            onChange={onToggleAllEligible}
            className="rounded border-border"
          />
          Select all eligible on this page
        </label>
      )}
      <div className="space-y-2">
        {packages.map((pkg, index) => (
          <PackageCard
            key={pkg.id}
            pkg={pkg}
            position={(page - 1) * pageSize + index + 1}
            showSelection={showSelection}
            selected={selectedIds.includes(pkg.id)}
            canSelect={showSelection && packageEligibleForDeliveryRequest(pkg)}
            onToggle={() => onTogglePackage(pkg)}
            onSchedule={onSchedule}
            onCancelDelivery={onCancelDelivery}
            cancellingId={cancellingId}
          />
        ))}
      </div>
      <PackagePagination
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        totalItems={totalItems}
        loading={loading}
        onPageChange={onPageChange}
      />
    </div>
  )
}

export function PackagesHistoryPanel() {
  const { dashboardStats, packagesRevision, refreshPackages } = useCustomerData()
  const [searchParams] = useSearchParams()
  const query = (searchParams.get('q') ?? '').trim().toLowerCase()
  const [selectedPackages, setSelectedPackages] = useState<Map<string, Package>>(new Map())
  const [showRequestModal, setShowRequestModal] = useState(false)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [activePage, setActivePage] = useState(1)
  const [activePendingPage, setActivePendingPage] = useState<number | null>(null)
  const [completedPage, setCompletedPage] = useState(1)
  const [completedPendingPage, setCompletedPendingPage] = useState<number | null>(null)
  const [activePackages, setActivePackages] = useState<Package[]>([])
  const [activeTotal, setActiveTotal] = useState(0)
  const [completedPackages, setCompletedPackages] = useState<Package[]>([])
  const [completedTotal, setCompletedTotal] = useState(0)
  const [readyCount, setReadyCount] = useState<number | null>(null)
  const [activeLoading, setActiveLoading] = useState(true)
  const [completedLoading, setCompletedLoading] = useState(true)
  const [activeError, setActiveError] = useState('')
  const [completedError, setCompletedError] = useState('')
  const [filter, setFilter] = useState<PackageFilter>('all')
  const [sort, setSort] = useState<'latest' | 'oldest'>('latest')

  const selectedIds = [...selectedPackages.keys()]
  const selectedList = [...selectedPackages.values()]
  const readyForPickupCount = readyCount ?? dashboardStats?.readyPickupDelivery ?? 0
  const hasPackages = activeTotal > 0 || completedTotal > 0
  const activePageToLoad = activePendingPage ?? activePage
  const completedPageToLoad = completedPendingPage ?? completedPage

  useEffect(() => {
    setSelectedPackages(new Map())
    setActivePage(1)
    setActivePendingPage(null)
    setCompletedPage(1)
    setCompletedPendingPage(null)
  }, [packagesRevision])

  useEffect(() => {
    let cancelled = false
    let keepLoading = false
    setActiveLoading(true)
    setActiveError('')
    fetchMyPackagePage('active', ACTIVE_PAGE_SIZE, (activePageToLoad - 1) * ACTIVE_PAGE_SIZE)
      .then((page) => {
        if (cancelled) return
        const pages = totalPagesFor(page.total, ACTIVE_PAGE_SIZE)
        const committedPage = Math.min(activePageToLoad, pages)
        setActiveTotal(page.total)
        setReadyCount(page.readyForPickupCount)
        if (committedPage !== activePageToLoad) {
          // Keep prior packages visible while re-fetching the clamped page.
          keepLoading = true
          setActivePage(committedPage)
          setActivePendingPage(committedPage)
          return
        }
        setActivePackages(page.packages)
        setActivePage(committedPage)
        setActivePendingPage(null)
        setSelectedPackages((current) => {
          if (current.size === 0) return current
          const next = new Map(current)
          for (const pkg of page.packages) {
            if (!next.has(pkg.id)) continue
            if (packageEligibleForDeliveryRequest(pkg)) next.set(pkg.id, pkg)
            else next.delete(pkg.id)
          }
          return next
        })
      })
      .catch((err) => {
        if (cancelled) return
        setActiveError(getErrorMessage(err))
        setActivePendingPage(null)
      })
      .finally(() => {
        if (!cancelled && !keepLoading) setActiveLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activePageToLoad, packagesRevision])

  useEffect(() => {
    let cancelled = false
    let keepLoading = false
    setCompletedLoading(true)
    setCompletedError('')
    fetchMyPackagePage('completed', COMPLETED_PAGE_SIZE, (completedPageToLoad - 1) * COMPLETED_PAGE_SIZE)
      .then((page) => {
        if (cancelled) return
        const pages = totalPagesFor(page.total, COMPLETED_PAGE_SIZE)
        const committedPage = Math.min(completedPageToLoad, pages)
        setCompletedTotal(page.total)
        if (committedPage !== completedPageToLoad) {
          keepLoading = true
          setCompletedPage(committedPage)
          setCompletedPendingPage(committedPage)
          return
        }
        setCompletedPackages(page.packages)
        setCompletedPage(committedPage)
        setCompletedPendingPage(null)
      })
      .catch((err) => {
        if (cancelled) return
        setCompletedError(getErrorMessage(err))
        setCompletedPendingPage(null)
      })
      .finally(() => {
        if (!cancelled && !keepLoading) setCompletedLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [completedPageToLoad, packagesRevision])

  function togglePackage(pkg: Package) {
    if (!packageEligibleForDeliveryRequest(pkg)) return
    setSelectedPackages((prev) => {
      const next = new Map(prev)
      if (next.has(pkg.id)) next.delete(pkg.id)
      else next.set(pkg.id, pkg)
      return next
    })
  }

  async function handleCancelDelivery(requestId: string) {
    if (!window.confirm('Cancel this pickup/delivery request?')) return
    setCancellingId(requestId)
    try {
      await cancelDeliveryRequest(requestId)
      setSelectedPackages(new Map())
      await refreshPackages()
    } finally {
      setCancellingId(null)
    }
  }

  function toggleAllEligibleOnActivePage() {
    const pageEligible = activePackages.filter(packageEligibleForDeliveryRequest)
    const allSelected =
      pageEligible.length > 0 && pageEligible.every((pkg) => selectedPackages.has(pkg.id))
    setSelectedPackages((prev) => {
      const next = new Map(prev)
      if (allSelected) {
        for (const pkg of pageEligible) next.delete(pkg.id)
      } else {
        for (const pkg of pageEligible) next.set(pkg.id, pkg)
      }
      return next
    })
  }

  function schedulePickup(pkg: Package) {
    if (!packageEligibleForDeliveryRequest(pkg)) return
    setSelectedPackages(new Map([[pkg.id, pkg]]))
    setShowRequestModal(true)
  }

  function matchesQuery(pkg: Package) {
    if (!query) return true
    return [pkg.tracking_number, pkg.carrier_tracking, pkg.item_description, pkg.status_label]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query))
  }

  function matchesFilter(pkg: Package) {
    if (!matchesQuery(pkg)) return false
    if (filter === 'received') return pkg.status === 'received'
    if (filter === 'customs') return pkg.status === 'customs'
    if (filter === 'in_transit') return pkg.status === 'in_transit'
    if (filter === 'ready') return pkg.status === 'ready_for_pickup'
    return true
  }

  function sortPackages(list: Package[]) {
    return [...list].sort((a, b) => {
      const at = new Date(a.received_at ?? a.created_at).getTime()
      const bt = new Date(b.received_at ?? b.created_at).getTime()
      return sort === 'latest' ? bt - at : at - bt
    })
  }

  const visibleActive = sortPackages(activePackages.filter(matchesFilter))
  const visibleCompleted = sortPackages(completedPackages.filter(matchesFilter))
  const filterChips: { id: Exclude<PackageFilter, 'all'>; label: string; count: number; icon: typeof PackageIcon }[] = [
    { id: 'received', label: 'Received', count: dashboardStats?.receivedFortLauderdale ?? 0, icon: PackageIcon },
    { id: 'customs', label: 'Customs', count: dashboardStats?.customs ?? 0, icon: Shield },
    { id: 'in_transit', label: 'In Transit', count: dashboardStats?.inTransit ?? 0, icon: Plane },
    { id: 'ready', label: 'Ready for delivery', count: dashboardStats?.readyPickupDelivery ?? 0, icon: Truck },
  ]
  const selectedChip = filter === 'all' ? null : filterChips.find((chip) => chip.id === filter)
  const activeGlanceCount = selectedChip ? selectedChip.count : activeTotal
  const activeGlanceLabel = selectedChip ? selectedChip.label : 'Active'
  const activePackageTotalJmd =
    filter === 'all' || filter === 'ready' ? (dashboardStats?.totalDueJmd ?? 0) : 0

  const cardProps = {
    selectedIds,
    onTogglePackage: togglePackage,
    onToggleAllEligible: toggleAllEligibleOnActivePage,
    onSchedule: schedulePickup,
    onCancelDelivery: handleCancelDelivery,
    cancellingId,
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold uppercase tracking-wide">Packages</h2>
          {query && (
            <p className="mt-1 text-xs text-muted">
              Matches for “{searchParams.get('q')}” on the loaded pages.
            </p>
          )}
        </div>
        {hasPackages && <ShippingHelpButton />}
      </div>

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {filterChips.map((chip) => {
            const Icon = chip.icon
            const active = filter === chip.id
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter((current) => (current === chip.id ? 'all' : chip.id))}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold ${
                  active
                    ? 'border-boss-gold bg-boss-gold text-black'
                    : 'border-boss-gold/35 bg-card text-foreground hover:bg-foreground/5'
                }`}
              >
                <Icon className="h-4 w-4" />
                {chip.label}
                <span className={active ? 'text-black/70' : 'text-boss-gold'}>({chip.count})</span>
              </button>
            )
          })}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted">
          Sort by:
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as 'latest' | 'oldest')}
            className="rounded-full border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground"
          >
            <option value="latest">Latest First</option>
            <option value="oldest">Oldest First</option>
          </select>
        </label>
      </div>

      {(dashboardStats?.totalDueJmd ?? 0) > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-boss-gold/35 bg-boss-gold/10 px-4 py-3 text-sm">
          <div>
            <p className="font-semibold text-foreground">Amount due {formatJmd(dashboardStats?.totalDueJmd)}</p>
            <p className="mt-1 text-muted">Pay online with a card, or use bank transfer.</p>
          </div>
          <Link to="/dashboard/pay">
            <Button type="button" className="!text-xs">
              Pay online
            </Button>
          </Link>
        </div>
      )}

      {readyForPickupCount > 0 && (
        <div className="mt-4 rounded-xl border border-boss-gold/35 bg-boss-gold/10 px-4 py-3 text-sm">
          <p className="font-semibold text-foreground">Pickup or home delivery available</p>
          <p className="mt-1 text-muted">
            Packages marked{' '}
            <span className="font-semibold text-boss-gold">Ready for Pickup</span> can be collected
            free at {PICKUP_LOCATION_LABEL} ({PICKUP_HOURS_SHORT}), or delivered to your door.
            Select eligible packages below, then tap{' '}
            <span className="font-semibold text-foreground">Request pickup or delivery</span>.
          </p>
        </div>
      )}

      {selectedList.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-boss-gold/15 px-3 py-1 text-xs font-semibold text-boss-gold">
            {selectedList.length} selected
          </span>
          <Button type="button" className="!text-xs" onClick={() => setShowRequestModal(true)}>
            Request pickup or delivery
          </Button>
          <button
            type="button"
            onClick={() => setSelectedPackages(new Map())}
            className="text-xs font-semibold text-muted hover:text-foreground"
          >
            Clear selection
          </button>
        </div>
      )}

      {(activeError || completedError) && (
        <div className="mt-4 space-y-2">
          {activeError && (
            <LoadErrorBanner message={activeError} onRetry={() => void refreshPackages()} />
          )}
          {completedError && (
            <LoadErrorBanner message={completedError} onRetry={() => void refreshPackages()} />
          )}
        </div>
      )}

      {activeLoading && completedLoading && !hasPackages ? (
        <p className="mt-4 text-sm text-muted">Loading packages...</p>
      ) : !activeLoading && !completedLoading && !hasPackages && !activeError && !completedError ? (
        <div className="relative mt-4 rounded-xl border border-border bg-card p-6 pr-16 text-sm text-muted">
          <div className="absolute right-3 top-3">
            <ShippingHelpButton />
          </div>
          No packages yet. Once your shipment is received at the Fort Lauderdale warehouse, it will appear
          here.
        </div>
      ) : (
        <div className="mt-6 space-y-8">
          <section>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-boss-gold/35 bg-card px-4 py-3">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wide text-foreground">{activeGlanceLabel}</h3>
                <p className="mt-1 text-xs text-muted">
                  {filter === 'all'
                    ? 'Packages still moving through our warehouse and delivery process.'
                    : 'Packages in this status.'}
                </p>
              </div>
              <div className="flex shrink-0 items-end gap-5">
                <p className="text-right leading-none" aria-label={`Package total ${formatJmd(activePackageTotalJmd)}`}>
                  <span className="block text-xl font-black tabular-nums text-boss-gold">
                    {formatJmd(activePackageTotalJmd)}
                  </span>
                  <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-muted">
                    total
                  </span>
                </p>
                <p className="text-right leading-none" aria-label={`${activeGlanceCount} ${activeGlanceLabel} packages`}>
                  <span className="block text-3xl font-black tabular-nums text-boss-gold">{activeGlanceCount}</span>
                  <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-muted">
                    packages
                  </span>
                </p>
              </div>
            </div>
            {activeLoading && activePackages.length === 0 ? (
              <p className="mt-4 text-sm text-muted">Loading active packages...</p>
            ) : visibleActive.length > 0 ? (
              <div className="mt-4">
                <PackageCards
                  packages={visibleActive}
                  page={activePage}
                  pageSize={ACTIVE_PAGE_SIZE}
                  totalItems={activeTotal}
                  loading={activeLoading || activePendingPage != null}
                  onPageChange={setActivePendingPage}
                  showSelection
                  {...cardProps}
                />
              </div>
            ) : activeTotal === 0 && !activeError && filter === 'all' ? (
              <p className="mt-4 rounded-xl border border-border bg-card p-6 text-sm text-muted">
                No active packages right now.
              </p>
            ) : filter !== 'all' && !activeLoading ? (
              <p className="mt-4 rounded-xl border border-border bg-card p-6 text-sm text-muted">
                No packages in this filter on the current page.
              </p>
            ) : null}
          </section>

          {filter === 'all' && (completedLoading || completedTotal > 0 || completedError) && (
            <section>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wide text-foreground">Completed</h3>
                  <p className="mt-1 text-xs text-muted">Delivered packages.</p>
                </div>
                <p className="text-right leading-none" aria-label={`${completedTotal} completed packages`}>
                  <span className="block text-3xl font-black tabular-nums text-foreground">{completedTotal}</span>
                  <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-muted">
                    packages
                  </span>
                </p>
              </div>
              {completedLoading && completedPackages.length === 0 ? (
                <p className="mt-4 text-sm text-muted">Loading completed packages...</p>
              ) : visibleCompleted.length > 0 ? (
                <div className="mt-4">
                  <PackageCards
                    packages={visibleCompleted}
                    page={completedPage}
                    pageSize={COMPLETED_PAGE_SIZE}
                    totalItems={completedTotal}
                    loading={completedLoading || completedPendingPage != null}
                    onPageChange={setCompletedPendingPage}
                    showSelection={false}
                    {...cardProps}
                  />
                </div>
              ) : completedError ? null : (
                <p className="mt-4 text-sm text-muted">No completed packages yet.</p>
              )}
            </section>
          )}
        </div>
      )}

      {showRequestModal && selectedList.length > 0 && (
        <RequestDeliveryModal
          packages={selectedList}
          onClose={() => setShowRequestModal(false)}
          onSubmitted={async () => {
            setSelectedPackages(new Map())
            await refreshPackages()
          }}
        />
      )}
    </div>
  )
}
