import { Copy, MapPin, Star, Truck, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchCommerce, type CommerceNotification, type CommerceSummary } from '../../api/commerce'
import { fetchMyPackagePage } from '../../api/packages'
import { BusinessAccountBadge } from '../../components/account/BusinessAccountBadge'
import { DashboardPackageStatsCard } from '../../components/account/DashboardPackageStatsCard'
import { useAuth } from '../../context/AuthContext'
import { useCustomerData } from '../../context/CustomerDataContext'
import { statusMeta } from '../../lib/deliveryUi'
import type { Package } from '../../types'

function money(value: number) {
  return `J$${value.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function timeAgo(value: string | null) {
  if (!value) return ''
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return ''
  const minutes = Math.max(1, Math.round((Date.now() - then) / 60000))
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  return `${days}d ago`
}

function dotClass(item: CommerceNotification) {
  const text = `${item.kind} ${item.title}`.toLowerCase()
  if (text.includes('customs')) return 'bg-sky-400'
  if (text.includes('received')) return 'bg-boss-gold'
  if (text.includes('payment') || text.includes('paid')) return 'bg-violet-400'
  if (text.includes('deliver')) return 'bg-emerald-400'
  return 'bg-boss-gold'
}

function statusTone(status: string) {
  if (status === 'delivered') return 'bg-emerald-500/15 text-emerald-400'
  if (status === 'in_transit') return 'bg-sky-500/15 text-sky-300'
  if (status === 'customs') return 'bg-amber-500/15 text-amber-300'
  if (status === 'ready_for_pickup') return 'bg-boss-gold/15 text-boss-gold'
  return 'bg-white/10 text-muted'
}

export function DashboardHomePage() {
  const { user } = useAuth()
  const { shippingAddress, dashboardStats } = useCustomerData()
  const [commerce, setCommerce] = useState<CommerceSummary | null>(null)
  const [packages, setPackages] = useState<Package[]>([])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void fetchCommerce()
      .then(setCommerce)
      .catch(() => {})
    void Promise.all([
      fetchMyPackagePage('active', 4, 0),
      fetchMyPackagePage('completed', 4, 0),
    ])
      .then(([active, completed]) => {
        const merged = [...active.packages, ...completed.packages].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        )
        setPackages(merged.slice(0, 4))
      })
      .catch(() => {})
  }, [])

  async function copyAddress() {
    if (!shippingAddress?.formatted) return
    await navigator.clipboard.writeText(shippingAddress.formatted)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const balance = commerce?.wallet_balance_jmd ?? 0
  const points = commerce?.points_balance ?? 0

  return (
    <div className="mx-auto grid max-w-6xl gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-black tracking-tight">Dashboard</h1>
              <BusinessAccountBadge user={user} />
            </div>
            <p className="mt-1 text-sm text-muted">Welcome back, {user?.first_name}.</p>
          </div>
          <div className="flex w-full min-w-0 items-stretch gap-2 sm:w-auto sm:gap-3">
            {dashboardStats && dashboardStats.totalDueJmd > 0 && (
              <Link
                to="/dashboard/pay"
                className="flex shrink-0 items-center justify-between gap-2 rounded-2xl bg-boss-gold px-3 py-2 text-black shadow-lg shadow-boss-gold/25 sm:gap-6 sm:px-4 sm:py-3"
              >
                <span className="text-xs font-semibold sm:text-sm">Amount due</span>
                <span className="text-base font-black sm:text-lg">{money(dashboardStats.totalDueJmd)}</span>
              </Link>
            )}
          <Link
            to="/dashboard/wallet"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-boss-gold/30 bg-gradient-to-r from-boss-gold/15 via-card to-card px-3 py-2 shadow-lg shadow-boss-gold/10 sm:flex-none sm:gap-4 sm:px-4 sm:py-3"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-boss-gold text-black sm:h-11 sm:w-11">
              <Wallet className="h-4 w-4 sm:h-5 sm:w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                Your wallet
              </span>
              <span className="block truncate text-lg font-black sm:text-xl">{commerce ? money(balance) : '—'}</span>
            </span>
            <span className="hidden h-10 w-px bg-border sm:block" />
            <span className="hidden sm:block">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                <Star className="h-3 w-3 text-boss-gold" /> Points
              </span>
              <span className="block text-xl font-black">{commerce ? points : '—'}</span>
            </span>
            <span className="ml-auto hidden rounded-full bg-boss-gold px-3 py-1.5 text-xs font-bold text-black sm:inline-flex">
              View wallet
            </span>
          </Link>
          </div>
        </div>

        <DashboardPackageStatsCard />

        <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
        <div className="min-w-0 flex-1 overflow-hidden rounded-2xl bg-gradient-to-br from-boss-gold via-amber-300 to-yellow-200 px-4 py-3 text-black shadow-lg shadow-boss-gold/20">
          <div className="flex items-center gap-3">
            <MapPin className="h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-black uppercase tracking-[0.16em]">
                Fort Lauderdale shipping address
              </p>
              <p className="mt-0.5 text-xs font-medium text-black/70">
                Use this address when shopping online. Always put your BOSS ID on address line 2.
              </p>
            </div>
            <img
              src="/Mailbox.png"
              alt=""
              className="h-14 w-16 shrink-0 object-contain object-right sm:h-16 sm:w-24"
            />
          </div>
          {shippingAddress ? (
            <address className="mt-3 flex items-center justify-between gap-4 rounded-3xl border-2 border-black bg-black px-4 py-3 text-white not-italic">
              <span>
                <span className="block text-xl font-black leading-tight sm:text-2xl">{shippingAddress.line1}</span>
                {shippingAddress.line2 && (
                  <span className="mt-0.5 block text-lg font-black tracking-wide">{shippingAddress.line2}</span>
                )}
                <span className="mt-0.5 block text-xs font-semibold text-white/70">
                  {shippingAddress.city}, {shippingAddress.state} {shippingAddress.zip}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void copyAddress()}
                className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-bold text-black"
              >
                <Copy className="h-4 w-4" />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </address>
          ) : (
            <p className="mt-3 text-sm font-semibold">Loading your warehouse address…</p>
          )}
        </div>

        {commerce?.local_delivery_enabled && (
          <Link
            to="/dashboard/local-delivery"
            className="flex w-full shrink-0 items-center gap-4 overflow-hidden rounded-3xl bg-boss-gold p-3 text-black shadow-lg shadow-boss-gold/25 transition-transform hover:-translate-y-0.5 lg:w-72 lg:flex-col lg:items-stretch lg:justify-between"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base font-black sm:text-lg">
                {commerce.active_delivery ? 'Track local delivery' : 'Start local delivery'}
              </span>
              <span className="mt-1 block text-xs font-medium text-black/70 sm:text-sm">
                {commerce.active_delivery
                  ? `${commerce.active_delivery.reference} · ${statusMeta(commerce.active_delivery.status).label}`
                  : 'Schedule a pickup and drop-off within Jamaica'}
              </span>
            </span>
            <span className="flex h-28 w-28 shrink-0 items-center justify-center self-center rounded-2xl bg-black lg:h-36 lg:w-full">
              <img src="/YellowDriver.png" alt="" className="h-24 w-24 object-contain lg:h-32 lg:w-32" />
            </span>
          </Link>
        )}
        </div>
      </div>

      <div className="space-y-6">
        <section className="rounded-3xl border border-border bg-card p-4 shadow-lg shadow-black/20">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">Recent notifications</h2>
            <Link to="/dashboard/notifications" className="text-xs font-semibold text-boss-gold">
              View all
            </Link>
          </div>
          {commerce && commerce.notifications.length === 0 && (
            <p className="rounded-2xl bg-background px-3 py-6 text-center text-sm text-muted">
              Package updates will land here.
            </p>
          )}
          <ul className="space-y-1">
            {(commerce?.notifications ?? []).slice(0, 4).map((item) => (
              <li key={item.id}>
                <Link
                  to="/dashboard/notifications"
                  className="flex gap-3 rounded-2xl px-2 py-3 hover:bg-foreground/5"
                >
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dotClass(item)}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold">{item.title}</span>
                      <span className="shrink-0 text-[11px] text-muted">{timeAgo(item.created_at)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted">{item.body}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-3xl border border-border bg-card p-4 shadow-lg shadow-black/20">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">Your recent deliveries</h2>
            <Link to="/dashboard/packages" className="text-xs font-semibold text-boss-gold">
              View all
            </Link>
          </div>
          {packages.length === 0 ? (
            <p className="rounded-2xl bg-background px-3 py-6 text-center text-sm text-muted">
              No packages yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {packages.map((pkg) => (
                <li key={pkg.id}>
                  <Link
                    to="/dashboard/packages"
                    className="flex items-center gap-3 rounded-2xl px-2 py-2.5 hover:bg-foreground/5"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-boss-gold/15 text-boss-gold">
                      <Truck className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-sm font-bold">{pkg.tracking_number}</span>
                      <span className="text-[11px] text-muted">{timeAgo(pkg.received_at ?? pkg.created_at)}</span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${statusTone(pkg.status)}`}>
                      {pkg.status_label}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
