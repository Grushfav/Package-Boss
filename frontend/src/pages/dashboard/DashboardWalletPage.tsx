import { useEffect, useState, type FormEvent } from 'react'
import { addWalletFunds, fetchCommerce, type CommerceSummary } from '../../api/commerce'
import { getErrorMessage } from '../../api/client'

function money(value: number) {
  return `J$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function DashboardWalletPage() {
  const [summary, setSummary] = useState<CommerceSummary | null>(null)
  const [amount, setAmount] = useState('1000')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetchCommerce()
      .then(setSummary)
      .catch((err) => setError(getErrorMessage(err)))
  }, [])

  async function handleAdd(event: FormEvent) {
    event.preventDefault()
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter an amount to add.')
      return
    }
    setSaving(true)
    setError('')
    try {
      setSummary(await addWalletFunds(value))
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-black tracking-tight">Wallet</h1>
        <p className="mt-1 text-sm text-muted">
          Cash you can spend on local delivery. Points are {summary?.points_percent ?? 5}% of what you
          spend, not of money you add.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-3xl border border-boss-gold/30 bg-gradient-to-br from-boss-gold/20 to-card p-6 shadow-lg shadow-boss-gold/10">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Balance</p>
          <p className="mt-3 text-4xl font-black">
            {summary ? money(summary.wallet_balance_jmd) : '—'}
          </p>
        </div>
        <div className="rounded-3xl border border-border bg-card p-6 shadow-lg shadow-black/20">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Points</p>
          <p className="mt-3 text-4xl font-black">{summary ? summary.points_balance : '—'}</p>
        </div>
      </div>
      <form onSubmit={(event) => void handleAdd(event)} className="space-y-3 rounded-3xl border border-border bg-card p-5">
        <label className="block text-sm font-semibold">
          Add funds (J$)
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 font-normal"
          />
        </label>
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-boss-gold px-4 py-2.5 text-sm font-bold text-black disabled:opacity-60"
        >
          {saving ? 'Adding…' : 'Add to wallet'}
        </button>
      </form>
      <section>
        <h3 className="text-sm font-bold uppercase tracking-wider text-muted">Activity</h3>
        <ul className="mt-3 space-y-2">
          {(summary?.wallet_activity ?? []).map((row) => (
            <li key={row.id} className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              <span>{row.memo}</span>
              <span className={row.amount_jmd < 0 ? 'text-muted' : 'font-semibold text-boss-green'}>
                {row.amount_jmd < 0 ? '−' : '+'}
                {money(Math.abs(row.amount_jmd))}
              </span>
            </li>
          ))}
          {summary && summary.wallet_activity.length === 0 && (
            <li className="text-sm text-muted">No wallet activity yet.</li>
          )}
        </ul>
      </section>
    </div>
  )
}
