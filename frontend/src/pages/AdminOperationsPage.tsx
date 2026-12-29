import {
  Activity,
  ArrowRight,
  ChevronDown,
  CircleDollarSign,
  Landmark,
  Minus,
  PackageCheck,
  PackageOpen,
  Scale,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  fetchActivityLog,
  fetchAdminOverview,
  fetchDimeAdminSummary,
  type DimeAdminSummary,
  fetchMonthlyGrowth,
  fetchPackagesByStatus,
  fetchPreAlertsVsReceives,
  fetchRecentCustomerSignups,
  fetchWeightDistribution,
} from '../api/admin'
import { getErrorMessage } from '../api/client'
import { KpiCard } from '../components/admin/KpiCard'
import { LoadErrorBanner } from '../components/ui/LoadErrorBanner'
import { formatAppDateTime } from '../lib/datetime'
import { momDelta, toShareRows, type ShareRow } from '../lib/metrics'
import { formatJmd } from '../lib/money'
import type { AdminOverview, AuditLogEntry, MonthlyGrowthPoint, RecentCustomerSignup } from '../types'

const SIGNUP_PAGE_SIZE = 5
const GOLD = '#eab308'
const GREEN = '#22c55e'
const FALLBACK_STATUS_COLOR = '#64748b'
const STATUS_ORDER = ['received', 'in_transit', 'customs', 'ready_for_pickup', 'delivered']
const STATUS_COLORS: Record<string, string> = {
  received: '#3b82f6',
  in_transit: '#a855f7',
  customs: '#f97316',
  ready_for_pickup: GOLD,
  delivered: GREEN,
}

const TOOLTIP_STYLE = {
  contentStyle: {
    background: 'var(--color-card)',
    border: '1px solid var(--color-border)',
    borderRadius: 12,
    color: 'var(--color-foreground)',
    fontSize: 12,
    boxShadow: '0 12px 32px rgb(0 0 0 / 0.25)',
  } satisfies CSSProperties,
  labelStyle: { color: 'var(--color-muted)', marginBottom: 4 } satisfies CSSProperties,
  itemStyle: { color: 'var(--color-foreground)', padding: 0 } satisfies CSSProperties,
}
const AXIS_TICK = { fill: 'currentColor', fontSize: 11 }

function formatLbs(value: number): string {
  const rounded = Math.round(value * 10) / 10
  const text =
    rounded === Math.trunc(rounded)
      ? rounded.toLocaleString('en-JM')
      : rounded.toLocaleString('en-JM', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return `${text} lbs`
}

function formatCompact(value: number): string {
  return Intl.NumberFormat('en-JM', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

function formatShortDate(dateStr: string) {
  const date = new Date(`${dateStr}T12:00:00`)
  if (Number.isNaN(date.getTime())) return dateStr.slice(5)
  return date.toLocaleDateString('en-JM', { month: 'short', day: 'numeric' })
}

function shortMonthLabel(label: string) {
  return label.split(' ')[0] ?? label
}

function isEarlyMonth() {
  return new Date().getDate() <= 5
}

type GrowthMetric = 'active_customers' | 'revenue_jmd' | 'weight_lbs'

const GROWTH_METRICS: {
  key: GrowthMetric
  label: string
  description: string
  icon: LucideIcon
  color: string
  format: (value: number) => string
  axisFormat: (value: number) => string
}[] = [
  {
    key: 'active_customers',
    label: 'Active shippers',
    description: 'Customers with at least one package received',
    icon: Users,
    color: GOLD,
    format: (v) => v.toLocaleString('en-JM'),
    axisFormat: formatCompact,
  },
  {
    key: 'revenue_jmd',
    label: 'Checkout revenue',
    description: 'Recorded checkout totals collected',
    icon: Wallet,
    color: GOLD,
    format: formatJmd,
    axisFormat: formatCompact,
  },
  {
    key: 'weight_lbs',
    label: 'Billable weight',
    description: 'Billable weight of packages received',
    icon: Scale,
    color: GREEN,
    format: formatLbs,
    axisFormat: formatCompact,
  },
]

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-foreground/[0.06] ${className}`} />
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted">{children}</h2>
  )
}

function Panel({
  title,
  description,
  action,
  children,
  className = '',
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-foreground">{title}</h3>
          {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
        </div>
        {action}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  )
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted">
      {children}
    </div>
  )
}

function DeltaPill({ current, previous }: { current: number; previous: number }) {
  const delta = momDelta(current, previous)

  if (!delta.isNew && isEarlyMonth()) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-xs font-semibold text-muted">
        <Minus className="h-3 w-3" aria-hidden />
        Early in month
      </span>
    )
  }

  const Icon = delta.direction === 'down' ? TrendingDown : delta.direction === 'up' ? TrendingUp : Minus
  const tone =
    delta.direction === 'up'
      ? 'bg-boss-green/15 text-boss-green'
      : delta.direction === 'down'
        ? 'bg-rose-500/15 text-rose-500'
        : 'bg-foreground/[0.06] text-muted'
  const text = delta.isNew
    ? 'New'
    : `${delta.pct! > 0 ? '+' : ''}${Math.round(delta.pct!).toLocaleString('en-JM')}%`

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${tone}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {text}
    </span>
  )
}

function ShareBars({ rows, color }: { rows: ShareRow[]; color: string }) {
  return (
    <ul className="space-y-4">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium text-foreground">{row.label}</span>
            <span className="tabular-nums text-muted">
              <span className="font-semibold text-foreground">{row.count.toLocaleString('en-JM')}</span>
              {' · '}
              {Math.round(row.share)}%
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-foreground/[0.06]" aria-hidden>
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{ width: `${row.relative}%`, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

function StatusPipeline({ rows, total }: { rows: ShareRow[]; total: number }) {
  if (total === 0) return <EmptyState>No packages yet.</EmptyState>

  return (
    <>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-foreground/[0.06]" aria-hidden>
        {rows
          .filter((row) => row.count > 0)
          .map((row) => (
            <div
              key={row.key}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{
                width: `${row.share}%`,
                background: STATUS_COLORS[row.key] ?? FALLBACK_STATUS_COLOR,
              }}
            />
          ))}
      </div>
      <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
        {rows.map((row) => (
          <li key={row.key} className="min-w-0">
            <p className="flex items-center gap-2 truncate text-xs font-medium text-muted">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: STATUS_COLORS[row.key] ?? FALLBACK_STATUS_COLOR }}
                aria-hidden
              />
              {row.label}
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-foreground">
              {row.count.toLocaleString('en-JM')}
              <span className="ml-1.5 text-xs font-semibold text-muted">{Math.round(row.share)}%</span>
            </p>
          </li>
        ))}
      </ul>
    </>
  )
}

function LegendStat({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <div>
      <p className="flex items-center gap-2 text-xs font-medium text-muted">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />
        {label}
      </p>
      <p className="mt-1 text-xl font-black tabular-nums text-foreground">{value.toLocaleString('en-JM')}</p>
    </div>
  )
}

function RequestLink({
  icon: Icon,
  title,
  active,
  today,
  total,
}: {
  icon: LucideIcon
  title: string
  active?: number
  today?: number
  total?: number
}) {
  return (
    <Link
      to="/warehouse/requests"
      className="group flex items-center gap-4 rounded-xl border border-border p-4 transition hover:border-boss-gold/35 hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
    >
      <span className="rounded-xl bg-boss-gold/15 p-2.5 text-boss-gold">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-xs tabular-nums text-muted">
          {today ?? '—'} today · {total ?? '—'} all time
        </span>
      </span>
      <span className="text-right">
        <span className="block text-2xl font-black tabular-nums text-foreground">{active ?? '—'}</span>
        <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">Active</span>
      </span>
      <ArrowRight
        className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-boss-gold"
        aria-hidden
      />
    </Link>
  )
}

export function AdminOperationsPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [dimeSummary, setDimeSummary] = useState<DimeAdminSummary | null>(null)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)
  const [statuses, setStatuses] = useState<{ status: string; label: string; count: number }[]>([])
  const [weights, setWeights] = useState<{ label: string; count: number }[]>([])
  const [compare, setCompare] = useState<{ date: string; pre_alerts: number; received: number }[]>([])
  const [monthlyGrowth, setMonthlyGrowth] = useState<MonthlyGrowthPoint[]>([])
  const [momLoadState, setMomLoadState] = useState<'loading' | 'ready' | 'error' | 'empty'>('loading')
  const [growthMetric, setGrowthMetric] = useState<GrowthMetric>('active_customers')
  const [recentActivity, setRecentActivity] = useState<AuditLogEntry[]>([])
  const [recentSignups, setRecentSignups] = useState<RecentCustomerSignup[]>([])
  const [signupTotal, setSignupTotal] = useState(0)
  const [signupOffset, setSignupOffset] = useState(0)
  const [signupsOpen, setSignupsOpen] = useState(false)
  const [signupsLoading, setSignupsLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    setOverviewError(null)
    setDetailsLoading(true)
    setMomLoadState('loading')

    async function loadDashboard() {
      try {
        const [nextOverview, nextDime] = await Promise.all([
          fetchAdminOverview(),
          fetchDimeAdminSummary().catch(() => null),
        ])
        if (!cancelled) {
          setOverview(nextOverview)
          setDimeSummary(nextDime)
        }
      } catch (err) {
        if (!cancelled) setOverviewError(getErrorMessage(err))
      }

      if (cancelled) return

      const [statusResult, weightResult, compareResult, growthResult, activityResult] =
        await Promise.allSettled([
          fetchPackagesByStatus(),
          fetchWeightDistribution(),
          fetchPreAlertsVsReceives(30),
          fetchMonthlyGrowth(12),
          fetchActivityLog(6, 0),
        ])

      if (cancelled) return
      if (statusResult.status === 'fulfilled') setStatuses(statusResult.value)
      if (weightResult.status === 'fulfilled') setWeights(weightResult.value)
      if (compareResult.status === 'fulfilled') setCompare(compareResult.value)
      if (activityResult.status === 'fulfilled') setRecentActivity(activityResult.value.activity)
      if (growthResult.status === 'fulfilled') {
        setMonthlyGrowth(growthResult.value.series)
        setMomLoadState(growthResult.value.series.length === 0 ? 'empty' : 'ready')
      } else {
        setMonthlyGrowth([])
        setMomLoadState('error')
      }
      setDetailsLoading(false)
    }

    loadDashboard()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  useEffect(() => {
    if (!signupsOpen) return
    let cancelled = false
    setSignupsLoading(true)
    fetchRecentCustomerSignups(7, SIGNUP_PAGE_SIZE, signupOffset)
      .then((data) => {
        if (cancelled) return
        setRecentSignups(data.customers)
        setSignupTotal(data.total)
      })
      .catch(() => {
        if (cancelled) return
        setRecentSignups([])
        setSignupTotal(0)
      })
      .finally(() => {
        if (!cancelled) setSignupsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [signupsOpen, signupOffset])

  const flowTotals = useMemo(
    () => ({
      preAlerts: compare.reduce((sum, day) => sum + day.pre_alerts, 0),
      received: compare.reduce((sum, day) => sum + day.received, 0),
    }),
    [compare],
  )

  const statusShares = useMemo(() => {
    const rank = (status: string) => {
      const index = STATUS_ORDER.indexOf(status)
      return index === -1 ? STATUS_ORDER.length : index
    }
    const ordered = [...statuses].sort((a, b) => rank(a.status) - rank(b.status))
    return toShareRows(ordered.map((item) => ({ key: item.status, label: item.label, count: item.count })))
  }, [statuses])

  const weightShares = useMemo(
    () => toShareRows(weights.map((item) => ({ key: item.label, label: item.label, count: item.count }))),
    [weights],
  )

  const momSummary = useMemo(() => {
    if (monthlyGrowth.length === 0) return null
    const current = monthlyGrowth[monthlyGrowth.length - 1]
    const previous = monthlyGrowth[monthlyGrowth.length - 2] ?? {
      active_customers: 0,
      revenue_jmd: 0,
      weight_lbs: 0,
      label: 'last month',
      month: '',
    }
    return { current, previous }
  }, [monthlyGrowth])

  const chartSeries = useMemo(
    () => monthlyGrowth.map((point) => ({ ...point, shortLabel: shortMonthLabel(point.label) })),
    [monthlyGrowth],
  )

  const activeGrowth = GROWTH_METRICS.find((metric) => metric.key === growthMetric) ?? GROWTH_METRICS[0]

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-boss-gold">Insights</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Metrics</h1>
          <p className="mt-1 text-sm text-muted">
            Package volume, revenue, and customer activity across Package Boss.
          </p>
        </div>
        <Link
          to="/warehouse/activity"
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold transition hover:border-boss-gold/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
        >
          <Activity className="h-4 w-4" aria-hidden />
          Activity log
        </Link>
      </header>

      {overviewError && (
        <LoadErrorBanner message={overviewError} onRetry={() => setReloadKey((key) => key + 1)} />
      )}

      <section aria-label="Package overview">
        <SectionHeading>Overview</SectionHeading>
        {overview ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              icon={PackageOpen}
              label="Received today"
              value={overview.packages_today.toLocaleString('en-JM')}
              detail={`${overview.packages_7d.toLocaleString('en-JM')} this week · ${overview.packages_30d.toLocaleString('en-JM')} in 30 days`}
            />
            <KpiCard
              icon={PackageCheck}
              label="Ready for pickup"
              value={overview.ready_for_pickup_count.toLocaleString('en-JM')}
              detail={`${formatJmd(overview.ready_for_pickup_due_jmd)} to collect`}
              tone="gold"
            />
            <KpiCard
              icon={CircleDollarSign}
              label="Est. value · 30 days"
              value={formatJmd(overview.revenue_30d_jmd)}
              detail="From packages received, not collections"
              tone="gold"
            />
            <KpiCard
              icon={Truck}
              label="Delivered"
              value={overview.delivered_count.toLocaleString('en-JM')}
              detail={`${overview.packages_total.toLocaleString('en-JM')} packages all time`}
              tone="success"
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Loading metrics">
            {[0, 1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-32 rounded-2xl" />
            ))}
          </div>
        )}

        {dimeSummary && (
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link to="/admin/payments" className="contents">
              <KpiCard
                icon={Wallet}
                label="Dime paid today"
                value={dimeSummary.paid_today.toLocaleString('en-JM')}
                detail={`${dimeSummary.failed_today.toLocaleString('en-JM')} failed today`}
                tone="gold"
              />
            </Link>
            <Link to="/admin/payments?status=unknown" className="contents">
              <KpiCard
                icon={CircleDollarSign}
                label="Open Dime attempts"
                value={dimeSummary.open_attempts.toLocaleString('en-JM')}
                detail={`${dimeSummary.unprocessed_webhooks.toLocaleString('en-JM')} unprocessed webhooks`}
              />
            </Link>
          </div>
        )}

        <Panel
          className="mt-3"
          title="Where packages are now"
          description="Current status of every package in the system"
          action={
            overview && (
              <span className="rounded-full bg-foreground/[0.06] px-3 py-1 text-xs font-semibold tabular-nums text-muted">
                {overview.in_transit.toLocaleString('en-JM')} in transit
              </span>
            )
          }
        >
          {detailsLoading ? (
            <div className="space-y-5">
              <Skeleton className="h-3 rounded-full" />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                {[0, 1, 2, 3, 4].map((item) => (
                  <Skeleton key={item} className="h-12" />
                ))}
              </div>
            </div>
          ) : (
            <StatusPipeline rows={statusShares.rows} total={statusShares.total} />
          )}
        </Panel>
      </section>

      <section aria-label="Growth this month">
        <SectionHeading>Growth</SectionHeading>
        <Panel
          title={momSummary ? `${momSummary.current.label} so far` : 'This month so far'}
          description={
            momSummary
              ? `Month to date compared with ${momSummary.previous.label}. Pick a metric to chart the last 12 months.`
              : 'Month to date compared with last month.'
          }
        >
          {momLoadState === 'loading' ? (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                {[0, 1, 2].map((item) => (
                  <Skeleton key={item} className="h-28" />
                ))}
              </div>
              <Skeleton className="h-64" />
            </div>
          ) : momLoadState === 'error' ? (
            <EmptyState>Couldn’t load month-over-month figures.</EmptyState>
          ) : momLoadState === 'empty' || !momSummary ? (
            <EmptyState>No monthly data yet.</EmptyState>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label="Chart metric">
                {GROWTH_METRICS.map((metric) => {
                  const selected = metric.key === growthMetric
                  const Icon = metric.icon
                  return (
                    <button
                      key={metric.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setGrowthMetric(metric.key)}
                      className={`rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold ${
                        selected
                          ? 'border-boss-gold/50 bg-boss-gold/[0.07]'
                          : 'border-border hover:border-foreground/20 hover:bg-foreground/[0.03]'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                        <Icon className={`h-4 w-4 ${selected ? 'text-boss-gold' : ''}`} aria-hidden />
                        {metric.label}
                      </span>
                      <span className="mt-2 block text-2xl font-black tabular-nums text-foreground">
                        {metric.format(momSummary.current[metric.key])}
                      </span>
                      <span className="mt-2 flex flex-wrap items-center gap-2">
                        <DeltaPill
                          current={momSummary.current[metric.key]}
                          previous={momSummary.previous[metric.key]}
                        />
                        <span className="text-xs text-muted">
                          vs {metric.format(momSummary.previous[metric.key])}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>

              <div className="mt-6">
                <p className="text-sm text-muted">{activeGrowth.description}, by month</p>
                <div className="mt-3 h-64 text-muted">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartSeries} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis
                        dataKey="shortLabel"
                        tick={AXIS_TICK}
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                      />
                      <YAxis
                        tick={AXIS_TICK}
                        tickLine={false}
                        axisLine={false}
                        width={48}
                        allowDecimals={false}
                        tickFormatter={activeGrowth.axisFormat}
                      />
                      <Tooltip
                        {...TOOLTIP_STYLE}
                        cursor={{ fill: 'currentColor', fillOpacity: 0.06 }}
                        labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ''}
                        formatter={(value) => [activeGrowth.format(Number(value ?? 0)), activeGrowth.label]}
                      />
                      <Bar dataKey={activeGrowth.key} radius={[6, 6, 0, 0]} maxBarSize={40}>
                        {chartSeries.map((point, index) => (
                          <Cell
                            key={point.month || index}
                            fill={activeGrowth.color}
                            fillOpacity={index === chartSeries.length - 1 ? 1 : 0.4}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          )}
        </Panel>
      </section>

      <section aria-label="Package trends">
        <SectionHeading>Trends</SectionHeading>
        <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr]">
          <Panel title="Package flow" description="Pre-alerts created vs. packages received, last 30 days">
            {detailsLoading ? (
              <div className="space-y-5">
                <div className="grid grid-cols-3 gap-4">
                  {[0, 1, 2].map((item) => (
                    <Skeleton key={item} className="h-12" />
                  ))}
                </div>
                <Skeleton className="h-60" />
              </div>
            ) : compare.length === 0 ? (
              <EmptyState>No package activity in the last 30 days.</EmptyState>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-4">
                  <LegendStat color={GOLD} label="Received" value={flowTotals.received} />
                  <LegendStat color={GREEN} label="Pre-alerts" value={flowTotals.preAlerts} />
                  <div>
                    <p className="text-xs font-medium text-muted">Pending pre-alerts</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-foreground">
                      {overview?.pending_pre_alerts.toLocaleString('en-JM') ?? '—'}
                    </p>
                  </div>
                </div>
                <div className="mt-5 h-60 text-muted">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={compare} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                      <defs>
                        <linearGradient id="flow-received" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={GOLD} stopOpacity={0.35} />
                          <stop offset="100%" stopColor={GOLD} stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="flow-prealerts" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={GREEN} stopOpacity={0.25} />
                          <stop offset="100%" stopColor={GREEN} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={AXIS_TICK}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={24}
                      />
                      <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip
                        {...TOOLTIP_STYLE}
                        cursor={{ stroke: 'currentColor', strokeOpacity: 0.25 }}
                        labelFormatter={(label) => formatShortDate(String(label))}
                      />
                      <Area
                        type="monotone"
                        dataKey="pre_alerts"
                        name="Pre-alerts"
                        stroke={GREEN}
                        strokeWidth={2}
                        fill="url(#flow-prealerts)"
                      />
                      <Area
                        type="monotone"
                        dataKey="received"
                        name="Received"
                        stroke={GOLD}
                        strokeWidth={2}
                        fill="url(#flow-received)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </Panel>

          <Panel title="Weight distribution" description="Packages by billable weight">
            {detailsLoading ? (
              <div className="space-y-5">
                {[0, 1, 2, 3, 4].map((item) => (
                  <Skeleton key={item} className="h-8" />
                ))}
              </div>
            ) : weightShares.total === 0 ? (
              <EmptyState>No weighed packages yet.</EmptyState>
            ) : (
              <ShareBars rows={weightShares.rows} color={GOLD} />
            )}
          </Panel>
        </div>
      </section>

      <section aria-label="Customers">
        <SectionHeading>Customers</SectionHeading>
        <div className="grid gap-3 lg:grid-cols-2">
          <Panel title="New customers" description="Signups, excluding staff accounts">
            <dl className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border">
              {[
                { label: 'Today', value: overview?.customers_today },
                { label: 'Last 7 days', value: overview?.customers_7d },
                { label: 'All time', value: overview?.customers_total },
              ].map((stat) => (
                <div key={stat.label} className="px-4 py-3">
                  <dt className="text-xs font-medium text-muted">{stat.label}</dt>
                  <dd className="mt-1 text-2xl font-black tabular-nums text-foreground">
                    {stat.value?.toLocaleString('en-JM') ?? '—'}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-4">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left text-sm font-semibold text-foreground transition hover:text-boss-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-boss-gold"
                aria-expanded={signupsOpen}
                onClick={() => setSignupsOpen((open) => !open)}
              >
                <span>Recent signups{overview ? ` (${overview.customers_7d})` : ''}</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted transition-transform ${signupsOpen ? 'rotate-180' : ''}`}
                  aria-hidden
                />
              </button>
              {signupsOpen && signupsLoading && (
                <div className="mt-3 space-y-2">
                  {[0, 1, 2].map((item) => (
                    <Skeleton key={item} className="h-12" />
                  ))}
                </div>
              )}
              {signupsOpen && !signupsLoading && recentSignups.length === 0 && (
                <p className="mt-3 text-sm text-muted">No signups in the last 7 days.</p>
              )}
              {signupsOpen && !signupsLoading && recentSignups.length > 0 && (
                <>
                  <ul className="mt-2 divide-y divide-border">
                    {recentSignups.map((customer) => (
                      <li key={customer.id} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{customer.full_name}</p>
                          <p className="mt-0.5 truncate text-xs text-muted">
                            {customer.contact_number || 'No phone'} · {customer.email}
                          </p>
                        </div>
                        {customer.created_at && (
                          <p className="shrink-0 text-xs text-muted">{formatAppDateTime(customer.created_at)}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                  {signupTotal > SIGNUP_PAGE_SIZE && (
                    <div className="mt-2 flex items-center justify-between gap-3 text-xs">
                      <button
                        type="button"
                        className="rounded-lg px-2 py-1 font-semibold text-boss-gold hover:bg-boss-gold/10 disabled:opacity-40"
                        disabled={signupOffset === 0 || signupsLoading}
                        onClick={() => setSignupOffset((current) => Math.max(0, current - SIGNUP_PAGE_SIZE))}
                      >
                        Previous
                      </button>
                      <p className="tabular-nums text-muted">
                        {signupOffset + 1}–{Math.min(signupOffset + SIGNUP_PAGE_SIZE, signupTotal)} of{' '}
                        {signupTotal}
                      </p>
                      <button
                        type="button"
                        className="rounded-lg px-2 py-1 font-semibold text-boss-gold hover:bg-boss-gold/10 disabled:opacity-40"
                        disabled={signupOffset + SIGNUP_PAGE_SIZE >= signupTotal || signupsLoading}
                        onClick={() => setSignupOffset((current) => current + SIGNUP_PAGE_SIZE)}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </Panel>

          <Panel title="Customer requests" description="Submissions waiting on the team">
            <div className="space-y-3">
              <RequestLink
                icon={Truck}
                title="Delivery requests"
                active={overview?.delivery_requests_active}
                today={overview?.delivery_requests_today}
                total={overview?.delivery_requests_total}
              />
              <RequestLink
                icon={Landmark}
                title="Payment proofs"
                active={overview?.bank_transfer_proofs_active}
                today={overview?.bank_transfer_proofs_today}
                total={overview?.bank_transfer_proofs_total}
              />
            </div>
          </Panel>
        </div>
      </section>

      <section aria-label="Recent activity">
        <SectionHeading>Activity</SectionHeading>
        <Panel
          title="Recent clerk activity"
          description="Latest package actions from the warehouse team"
          action={
            <Link
              to="/warehouse/activity"
              className="inline-flex items-center gap-1 text-sm font-semibold text-boss-gold hover:underline"
            >
              View all
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          }
        >
          {detailsLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((item) => (
                <Skeleton key={item} className="h-12" />
              ))}
            </div>
          ) : recentActivity.length === 0 ? (
            <EmptyState>No package actions logged yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {recentActivity.map((entry) => (
                <li key={entry.id} className="flex items-start gap-3 py-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-boss-gold/15 text-sm font-bold text-boss-gold"
                    aria-hidden
                  >
                    {entry.actor_name?.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{entry.summary}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {entry.actor_name} · <span className="capitalize">{entry.actor_role}</span>
                    </p>
                  </div>
                  <time className="shrink-0 text-xs text-muted" dateTime={entry.created_at}>
                    {formatAppDateTime(entry.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </section>
    </div>
  )
}
