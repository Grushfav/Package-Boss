import { CreditCard, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  disableDimeAdminCard,
  fetchDimeAdminAttempt,
  fetchDimeAdminAttempts,
  fetchDimeAdminCardRequests,
  fetchDimeAdminCards,
  fetchDimeAdminSummary,
  fetchDimeAdminWebhooks,
  reconcileDimeAdminAttempt,
  reconcileDimeAdminRefund,
  refundDimeAdminAttempt,
  reprocessDimeAdminWebhook,
  type DimeAdminAttempt,
  type DimeAdminCard,
  type DimeAdminCardRequest,
  type DimeAdminSummary,
  type DimeAdminWebhook,
} from '../api/admin'
import { getErrorMessage } from '../api/client'
import { Button } from '../components/ui/Button'
import { IconBadge } from '../components/ui/IconBadge'
import { Input } from '../components/ui/Input'
import { formatAppDateTime } from '../lib/datetime'
import { formatJmd } from '../lib/money'

const PAGE_SIZE = 25
const TABS = [
  { id: 'attempts', label: 'Attempts' },
  { id: 'cards', label: 'Cards' },
  { id: 'setup', label: 'Card setup' },
  { id: 'webhooks', label: 'Webhooks' },
] as const

type TabId = (typeof TABS)[number]['id']

function jamaicaIsoDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Jamaica',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function monthStart() {
  return `${jamaicaIsoDate().slice(0, 8)}01`
}

function statusClass(status: string) {
  const value = status.toLowerCase()
  if (value === 'paid' || value === 'success' || value === 'succeeded') return 'text-emerald-400'
  if (value === 'failed') return 'text-red-400'
  if (value === 'unknown' || value === 'pending' || value === 'verification') return 'text-boss-gold'
  return 'text-muted'
}

export function AdminPaymentsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = (TABS.some((item) => item.id === searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'attempts') as TabId
  const selectedAttemptId = searchParams.get('attempt')

  const [summary, setSummary] = useState<DimeAdminSummary | null>(null)
  const [from, setFrom] = useState(monthStart)
  const [to, setTo] = useState(jamaicaIsoDate)
  const [status, setStatus] = useState(searchParams.get('status') || '')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempts, setAttempts] = useState<DimeAdminAttempt[]>([])
  const [cards, setCards] = useState<DimeAdminCard[]>([])
  const [requests, setRequests] = useState<DimeAdminCardRequest[]>([])
  const [webhooks, setWebhooks] = useState<DimeAdminWebhook[]>([])
  const [includeDisabled, setIncludeDisabled] = useState(true)
  const [unprocessedOnly, setUnprocessedOnly] = useState(false)
  const [selected, setSelected] = useState<DimeAdminAttempt | null>(null)
  const [busy, setBusy] = useState(false)
  const [refundAmount, setRefundAmount] = useState('')
  const [refundReason, setRefundReason] = useState('')

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1

  const setTab = (next: TabId) => {
    const params = new URLSearchParams(searchParams)
    params.set('tab', next)
    if (next !== 'attempts') params.delete('attempt')
    setSearchParams(params)
    setOffset(0)
    setError('')
    setNotice('')
  }

  const loadSummary = useCallback(async () => {
    setSummary(await fetchDimeAdminSummary())
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      await loadSummary()
      if (tab === 'attempts') {
        const data = await fetchDimeAdminAttempts({
          from,
          to,
          status,
          q: query,
          limit: PAGE_SIZE,
          offset,
        })
        setAttempts(data.attempts)
        setTotal(data.total)
      } else if (tab === 'cards') {
        const data = await fetchDimeAdminCards({
          q: query,
          include_disabled: includeDisabled,
          limit: PAGE_SIZE,
          offset,
        })
        setCards(data.cards)
        setTotal(data.total)
      } else if (tab === 'setup') {
        const data = await fetchDimeAdminCardRequests({
          status,
          q: query,
          limit: PAGE_SIZE,
          offset,
        })
        setRequests(data.requests)
        setTotal(data.total)
      } else {
        const data = await fetchDimeAdminWebhooks({
          q: query,
          unprocessed: unprocessedOnly,
          limit: PAGE_SIZE,
          offset,
        })
        setWebhooks(data.events)
        setTotal(data.total)
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [from, includeDisabled, loadSummary, offset, query, status, tab, to, unprocessedOnly])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!selectedAttemptId) {
      setSelected(null)
      return
    }
    let cancelled = false
    fetchDimeAdminAttempt(selectedAttemptId)
      .then((attempt) => {
        if (!cancelled) {
          setSelected(attempt)
          setRefundAmount(String(attempt.remaining_refundable_jmd || ''))
        }
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [selectedAttemptId])

  const openAttempt = (id: string) => {
    const params = new URLSearchParams(searchParams)
    params.set('tab', 'attempts')
    params.set('attempt', id)
    setSearchParams(params)
  }

  async function runAction(action: () => Promise<void>, success: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(success)
      await load()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const summaryCards = useMemo(
    () => [
      { label: 'Paid today', value: summary?.paid_today ?? '—' },
      { label: 'Failed today', value: summary?.failed_today ?? '—' },
      { label: 'Open attempts', value: summary?.open_attempts ?? '—' },
      { label: 'Unprocessed webhooks', value: summary?.unprocessed_webhooks ?? '—' },
      { label: 'Open refunds', value: summary?.open_refunds ?? '—' },
    ],
    [summary],
  )

  return (
    <div className="px-4 py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <IconBadge icon={CreditCard} size="sm" />
          <div>
            <h1 className="text-lg font-bold uppercase tracking-wide">Dime Pay</h1>
            <p className="mt-1 text-sm text-muted">
              Online card attempts, saved cards, setup requests, refunds, and webhook health.
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" onClick={() => void load()} disabled={loading}>
          <Search className="h-4 w-4" />
          {loading ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {summaryCards.map((item) => (
          <div key={item.label} className="rounded-2xl border border-border bg-card px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{item.label}</p>
            <p className="mt-1 text-2xl font-black tabular-nums">{item.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              tab === item.id ? 'bg-boss-gold/15 text-boss-gold' : 'text-muted hover:bg-card'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        {tab === 'attempts' && (
          <>
            <label className="text-xs font-semibold text-muted">
              From
              <input
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value)
                  setOffset(0)
                }}
                className="mt-1 block rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </label>
            <label className="text-xs font-semibold text-muted">
              To
              <input
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value)
                  setOffset(0)
                }}
                className="mt-1 block rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </label>
            <label className="text-xs font-semibold text-muted">
              Status
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value)
                  setOffset(0)
                }}
                className="mt-1 block rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="">All</option>
                <option value="created">Created</option>
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="failed">Failed</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
          </>
        )}
        {tab === 'setup' && (
          <label className="text-xs font-semibold text-muted">
            Status
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setOffset(0)
              }}
              className="mt-1 block rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="">All</option>
              <option value="STARTED">Started</option>
              <option value="VERIFICATION">Verification</option>
              <option value="SUCCESS">Success</option>
              <option value="FAILED">Failed</option>
            </select>
          </label>
        )}
        {tab === 'cards' && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeDisabled}
              onChange={(event) => {
                setIncludeDisabled(event.target.checked)
                setOffset(0)
              }}
            />
            Include disabled cards
          </label>
        )}
        {tab === 'webhooks' && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={unprocessedOnly}
              onChange={(event) => {
                setUnprocessedOnly(event.target.checked)
                setOffset(0)
              }}
            />
            Unprocessed only
          </label>
        )}
        <div className="min-w-[220px] flex-1">
          <Input
            label="Search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setOffset(0)
            }}
            placeholder="Customer, BOSS ID, invoice, token, or tracking"
          />
        </div>
      </div>

      {error && <p className="mb-4 text-sm text-red-400">{error}</p>}
      {notice && <p className="mb-4 text-sm text-emerald-300">{notice}</p>}

      {tab === 'attempts' && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="min-w-[960px] w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Reference</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    Loading…
                  </td>
                </tr>
              ) : attempts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    No Dime payment attempts in this range.
                  </td>
                </tr>
              ) : (
                attempts.map((attempt) => (
                  <tr
                    key={attempt.id}
                    className="cursor-pointer border-b border-border last:border-b-0 hover:bg-foreground/[0.03]"
                    onClick={() => openAttempt(attempt.id)}
                  >
                    <td className="px-4 py-3 text-muted">{formatAppDateTime(attempt.created_at)}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{attempt.customer_name ?? '—'}</p>
                      {attempt.shipping_id && (
                        <p className="mt-0.5 font-mono text-xs text-muted">{attempt.shipping_id}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{formatJmd(attempt.amount_jmd)}</td>
                    <td className={`px-4 py-3 font-semibold uppercase ${statusClass(attempt.status)}`}>
                      {attempt.status}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-boss-gold">
                      {attempt.invoice_number ?? '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted">{attempt.origin_id}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'cards' && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="min-w-[800px] w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Card</th>
                <th className="px-4 py-3">Consent</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    Loading…
                  </td>
                </tr>
              ) : cards.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    No saved cards found.
                  </td>
                </tr>
              ) : (
                cards.map((card) => (
                  <tr key={card.id} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{card.customer_name ?? '—'}</p>
                      {card.shipping_id && (
                        <p className="mt-0.5 font-mono text-xs text-muted">{card.shipping_id}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {(card.brand || 'Card').toUpperCase()} ···· {card.last_four || '****'}
                      {card.expiry ? ` · ${card.expiry}` : ''}
                    </td>
                    <td className="px-4 py-3 text-muted">{formatAppDateTime(card.consent_at)}</td>
                    <td className="px-4 py-3">{card.active ? 'Active' : 'Disabled'}</td>
                    <td className="px-4 py-3 text-right">
                      {card.active && (
                        <Button
                          type="button"
                          variant="outline"
                          className="!text-xs"
                          disabled={busy}
                          onClick={() =>
                            void runAction(async () => {
                              await disableDimeAdminCard(card.id)
                            }, 'Saved card disabled.')
                          }
                        >
                          Disable
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'setup' && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="min-w-[800px] w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Card</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted">
                    Loading…
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted">
                    No card setup requests found.
                  </td>
                </tr>
              ) : (
                requests.map((request) => (
                  <tr key={request.id} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-3 text-muted">{formatAppDateTime(request.created_at)}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{request.customer_name ?? '—'}</p>
                      {request.shipping_id && (
                        <p className="mt-0.5 font-mono text-xs text-muted">{request.shipping_id}</p>
                      )}
                    </td>
                    <td className={`px-4 py-3 font-semibold uppercase ${statusClass(request.status)}`}>
                      {request.status}
                    </td>
                    <td className="px-4 py-3">
                      {request.last_four
                        ? `${(request.brand || 'Card').toUpperCase()} ···· ${request.last_four}`
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'webhooks' && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="min-w-[900px] w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Received</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Processed</th>
                <th className="px-4 py-3">Error</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    Loading…
                  </td>
                </tr>
              ) : webhooks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    No webhook events found.
                  </td>
                </tr>
              ) : (
                webhooks.map((event) => (
                  <tr key={event.event_id} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-3 text-muted">{formatAppDateTime(event.received_at)}</td>
                    <td className="px-4 py-3">{event.event_type}</td>
                    <td className="px-4 py-3 font-mono text-xs text-muted">{event.event_id}</td>
                    <td className="px-4 py-3 text-muted">{formatAppDateTime(event.processed_at)}</td>
                    <td className="px-4 py-3 text-red-400">{event.last_error || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        variant="outline"
                        className="!text-xs"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            await reprocessDimeAdminWebhook(event.event_id)
                          }, 'Webhook reprocessed.')
                        }
                      >
                        Reprocess
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between">
          <p className="text-sm text-muted">
            Page {currentPage} of {totalPages} ({total})
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="!py-2 !text-xs"
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={offset + PAGE_SIZE >= total || loading}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="!py-2 !text-xs"
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {selected && (
        <section className="mt-6 rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Payment detail</h2>
              <p className="mt-1 text-lg font-black">{formatJmd(selected.amount_jmd)}</p>
              <p className={`mt-1 text-sm font-semibold uppercase ${statusClass(selected.status)}`}>
                {selected.status}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                const params = new URLSearchParams(searchParams)
                params.delete('attempt')
                setSearchParams(params)
              }}
            >
              Close
            </Button>
          </div>

          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted">Customer</dt>
              <dd>
                {selected.customer_name ?? '—'} {selected.shipping_id ? `· ${selected.shipping_id}` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Invoice</dt>
              <dd>
                {selected.invoice_number ? (
                  <Link to="/admin/invoices" className="font-semibold text-boss-gold">
                    {selected.invoice_number}
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Origin ID</dt>
              <dd className="font-mono text-xs">{selected.origin_id}</dd>
            </div>
            <div>
              <dt className="text-muted">Dime order</dt>
              <dd className="font-mono text-xs">{selected.provider_order_token ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Dime transaction</dt>
              <dd className="font-mono text-xs">{selected.provider_transaction_token ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Saved card</dt>
              <dd>
                {selected.saved_card
                  ? `${(selected.saved_card.brand || 'Card').toUpperCase()} ···· ${selected.saved_card.last_four || '****'}`
                  : 'New card checkout'}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Error</dt>
              <dd>{selected.error_code ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Refunded</dt>
              <dd>
                {formatJmd(selected.refunded_jmd)} · remaining {formatJmd(selected.remaining_refundable_jmd)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Paid at</dt>
              <dd>{formatAppDateTime(selected.paid_at)}</dd>
            </div>
          </dl>

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Packages</p>
            <ul className="mt-2 space-y-1 text-sm">
              {selected.packages.map((pkg) => (
                <li key={pkg.id}>
                  {pkg.tracking_number ?? pkg.id} · {pkg.status ?? '—'} · billing {pkg.billing_status ?? '—'}
                </li>
              ))}
            </ul>
          </div>

          {(selected.status === 'pending' || selected.status === 'unknown') && (
            <div className="mt-4">
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(async () => {
                    const attempt = await reconcileDimeAdminAttempt(selected.id)
                    setSelected(attempt)
                  }, 'Payment reconciled.')
                }
              >
                Reconcile payment
              </Button>
            </div>
          )}

          {selected.status === 'paid' && selected.remaining_refundable_jmd > 0 && (
            <form
              className="mt-5 grid gap-3 sm:grid-cols-[140px_1fr_auto]"
              onSubmit={(event) => {
                event.preventDefault()
                void runAction(async () => {
                  const attempt = await refundDimeAdminAttempt(selected.id, {
                    amount: refundAmount ? Number(refundAmount) : undefined,
                    reason: refundReason,
                  })
                  setSelected(attempt)
                  setRefundReason('')
                }, 'Refund submitted.')
              }}
            >
              <Input
                label="Refund amount"
                inputMode="decimal"
                value={refundAmount}
                onChange={(event) => setRefundAmount(event.target.value)}
              />
              <Input
                label="Reason"
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                required
              />
              <div className="flex items-end">
                <Button type="submit" disabled={busy}>
                  Refund
                </Button>
              </div>
            </form>
          )}

          {selected.refunds.length > 0 && (
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Refunds</p>
              <ul className="mt-2 space-y-2 text-sm">
                {selected.refunds.map((refund) => (
                  <li
                    key={refund.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
                  >
                    <span>
                      {formatJmd(refund.amount_jmd)} · {refund.status} · {refund.reason}
                    </span>
                    {(refund.status === 'pending' || refund.status === 'unknown') && (
                      <Button
                        type="button"
                        variant="outline"
                        className="!text-xs"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const attempt = await reconcileDimeAdminRefund(refund.id)
                            setSelected(attempt)
                          }, 'Refund reconciled.')
                        }
                      >
                        Reconcile refund
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
