import { useEffect, useState } from 'react'
import { fetchNotifications, markNotificationsRead, type CommerceNotification } from '../../api/commerce'
import { getErrorMessage } from '../../api/client'

function formatWhen(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function PackageUpdatesSection() {
  const [items, setItems] = useState<CommerceNotification[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    fetchNotifications()
      .then(async (notifications) => {
        if (cancelled) return
        setItems(notifications)
        if (notifications.some((item) => !item.read)) {
          await markNotificationsRead()
        }
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section className="mb-8">
      <h2 className="text-lg font-bold uppercase tracking-wide">Recent updates</h2>
      <p className="mt-1 text-sm text-muted">Package status changes and local delivery updates.</p>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      {loading ? (
        <p className="mt-4 text-sm text-muted">Loading updates…</p>
      ) : items.length === 0 ? (
        <p className="mt-4 rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted">
          No updates yet. Package status changes will show up here.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-border bg-card px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold">{item.title}</p>
                <p className="shrink-0 text-xs text-muted">{formatWhen(item.created_at)}</p>
              </div>
              <p className="mt-1 text-sm text-muted">{item.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
