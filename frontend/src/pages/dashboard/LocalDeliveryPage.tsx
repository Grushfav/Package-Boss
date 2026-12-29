import { Check, MapPin } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { fetchCommerce } from '../../api/commerce'
import {
  createDelivery,
  fetchMyDeliveries,
  lookupBossId,
  quoteDelivery,
  uploadDeliveryFile,
  type DeliveryJob,
  type DeliveryQuote,
} from '../../api/deliveries'
import { fetchSavedCards, type SavedCard } from '../../api/payments'
import { reversePlace, searchPlaces, placeLabel, type GeoResult } from '../../api/geo'
import { ConfirmDialog } from '../../components/delivery/ConfirmDialog'
import { StatusBadge } from '../../components/delivery/StatusBadge'
import { DeliveryMap } from '../../components/maps/DeliveryMap'
import {
  DELIVERY_NOTES_LABEL,
  formatJmdFromCents,
  speedLabel,
  statusMeta,
  vehicleLabel,
} from '../../lib/deliveryUi'

const STEPS = ['Item', 'Pickup', 'Drop-off']
const ITEM_TYPES = ['documents', 'food', 'electronics', 'clothing', 'hardware', 'other']
const SPEEDS = [
  { id: 'immediate', label: 'Immediate', hint: 'A driver is requested now.' },
  { id: 'same_day', label: 'Same day', hint: 'Delivered later today.' },
  { id: 'scheduled', label: 'Scheduled', hint: 'Choose a pickup time.' },
]

interface StopState {
  label: string
  line: string
  parish: string
  lat: number | null
  lng: number | null
}

const emptyStop = (label: string): StopState => ({ label, line: '', parish: '', lat: null, lng: null })

export function LocalDeliveryPage() {
  const [enabled, setEnabled] = useState(true)
  const [jobs, setJobs] = useState<DeliveryJob[]>([])
  const [booking, setBooking] = useState(false)
  const [step, setStep] = useState(0)
  const [itemType, setItemType] = useState('documents')
  const [packageCount, setPackageCount] = useState(1)
  const [isBulky, setIsBulky] = useState(false)
  const [vehicle, setVehicle] = useState('bike')
  const [speed, setSpeed] = useState('same_day')
  const [scheduledFor, setScheduledFor] = useState('')
  const [notes, setNotes] = useState('')
  const [photoKey, setPhotoKey] = useState('')
  const [pickup, setPickup] = useState<StopState>(emptyStop('Pickup'))
  const [dropoff, setDropoff] = useState<StopState>(emptyStop('Drop-off'))
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeoResult[]>([])
  const [bossId, setBossId] = useState('')
  const [recipient, setRecipient] = useState<{ user_id: string; display_name: string; parish: string | null } | null>(null)
  const [quote, setQuote] = useState<DeliveryQuote | null>(null)
  const [cards, setCards] = useState<SavedCard[]>([])
  const [cardId, setCardId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    void Promise.all([fetchCommerce(), fetchMyDeliveries(), fetchSavedCards().catch(() => [] as SavedCard[])])
      .then(([summary, deliveries, saved]) => {
        setEnabled(summary.local_delivery_enabled)
        setJobs(deliveries)
        setCards(saved)
        if (saved[0]) setCardId(saved[0].id)
        if (deliveries.every((job) => ['completed', 'cancelled'].includes(job.status))) setBooking(true)
      })
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  const activeJobs = jobs.filter((job) => !['completed', 'cancelled'].includes(job.status))
  const pastJobs = jobs.filter((job) => ['completed', 'cancelled'].includes(job.status))
  const currentStop = step === 1 ? pickup : dropoff
  const setCurrentStop = step === 1 ? setPickup : setDropoff

  async function runSearch() {
    setError('')
    if (query.trim().length < 2) {
      setError('Enter at least two characters to search.')
      return
    }
    try {
      setResults(await searchPlaces(query))
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function pickOnMap(coords: { lat: number; lng: number }) {
    setCurrentStop((prev) => ({
      ...prev,
      lat: coords.lat,
      lng: coords.lng,
      line: prev.line.trim().length >= 3 ? prev.line : 'Pinned location',
    }))
    try {
      const nearby = await reversePlace(coords.lat, coords.lng)
      const first = nearby[0]
      if (first) {
        setCurrentStop((prev) => ({
          ...prev,
          line: placeLabel(first) || prev.line,
          parish: first.parish || prev.parish,
        }))
      }
    } catch {
      // Pin coordinates still stand if reverse lookup is unavailable.
    }
  }

  function applyResult(place: GeoResult) {
    setCurrentStop({
      label: place.name || currentStop.label,
      line: placeLabel(place),
      parish: place.parish || '',
      lat: place.latitude,
      lng: place.longitude,
    })
    setResults([])
    setQuery('')
  }

  async function lookupRecipient() {
    setError('')
    try {
      setRecipient(await lookupBossId(bossId))
    } catch (err) {
      setRecipient(null)
      setError(getErrorMessage(err))
    }
  }

  async function goNext() {
    setError('')
    if (step === 1 && (pickup.lat == null || pickup.lng == null || pickup.line.trim().length < 3)) {
      setError('Search for the pickup or drop a pin on the map.')
      return
    }
    if (step === 2 && (dropoff.lat == null || dropoff.lng == null || dropoff.line.trim().length < 3)) {
      setError('Search for the drop-off or drop a pin on the map.')
      return
    }
    if (step === 2 && speed === 'scheduled' && !scheduledFor) {
      setError('Choose a scheduled pickup time.')
      return
    }
    if (step < 2) {
      setStep((value) => value + 1)
      setQuery('')
      setResults([])
      return
    }
    setBusy(true)
    try {
      setQuote(
        await quoteDelivery({
          item_type: itemType,
          is_bulky: isBulky,
          recommended_vehicle: vehicle,
          delivery_speed: speed,
          scheduled_for: scheduledFor || undefined,
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          dropoff_lat: dropoff.lat,
          dropoff_lng: dropoff.lng,
          package_photo_r2_key: photoKey || undefined,
        }),
      )
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!cardId) {
      setError('Save a card on Pay online, then authorize this delivery.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const created = await createDelivery({
        item_type: itemType,
        package_count: packageCount,
        is_bulky: isBulky,
        recommended_vehicle: vehicle,
        delivery_speed: speed,
        scheduled_for: scheduledFor || undefined,
        pickup_notes: notes,
        dropoff_notes: notes,
        package_photo_r2_key: photoKey || undefined,
        pickup_label: pickup.label,
        pickup_line: pickup.line,
        pickup_parish: pickup.parish,
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        dropoff_label: dropoff.label,
        dropoff_line: dropoff.line,
        dropoff_parish: dropoff.parish,
        dropoff_lat: dropoff.lat,
        dropoff_lng: dropoff.lng,
        recipient_user_id: recipient?.user_id,
        saved_card_id: cardId,
      })
      setJobs((prev) => [created, ...prev])
      setQuote(null)
      setBooking(false)
      setConfirmOpen(false)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const pins = useMemo(() => {
    const list = []
    if (pickup.lat != null && pickup.lng != null) list.push({ lat: pickup.lat, lng: pickup.lng, color: '#eab308' })
    if (dropoff.lat != null && dropoff.lng != null) list.push({ lat: dropoff.lat, lng: dropoff.lng, color: '#22c55e' })
    return list
  }, [pickup, dropoff])

  if (loading) return <p className="text-sm text-muted">Loading local delivery…</p>

  if (!enabled && activeJobs.length === 0) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h2 className="text-2xl font-black">Local delivery</h2>
        <p className="rounded-2xl border border-border bg-card px-4 py-6 text-sm text-muted">
          Local delivery is turned off right now. Check back later or contact Package Boss.
        </p>
      </div>
    )
  }

  if (quote) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h2 className="text-2xl font-black">Review and authorize</h2>
        {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <div className="space-y-2 rounded-2xl border border-border bg-card p-4 text-sm">
          <p className="font-semibold">{pickup.line}</p>
          <p className="text-muted">to {dropoff.line}</p>
          <p className="text-muted">
            {vehicleLabel(vehicle)} · {speedLabel(speed)}
            {isBulky ? ' · Bulky' : ''}
          </p>
          {recipient && (
            <p className="text-muted">
              Recipient {recipient.display_name} · {recipient.parish}
            </p>
          )}
          <p className="text-3xl font-black">{formatJmdFromCents(quote.estimated_amount_cents)}</p>
          <p className="text-sm text-muted">
            Card hold {formatJmdFromCents(quote.authorized_amount_cents)} until the delivery is captured.
          </p>
        </div>
        {cards.length === 0 ? (
          <Link to="/dashboard/pay" className="inline-flex min-h-11 items-center text-sm font-semibold text-boss-gold">
            Save a card before booking
          </Link>
        ) : (
          <label className="block text-sm">
            Card
            <select
              value={cardId}
              onChange={(event) => setCardId(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base"
            >
              {cards.map((card) => (
                <option key={card.id} value={card.id}>
                  {(card.brand || 'Card').toUpperCase()} ···· {card.last_four}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex justify-between gap-3">
          <button type="button" onClick={() => setQuote(null)} className="min-h-11 rounded-xl border border-border px-4 text-sm">
            Back
          </button>
          <button
            type="button"
            disabled={busy || !cardId}
            onClick={() => setConfirmOpen(true)}
            className="min-h-11 rounded-xl bg-boss-gold px-5 text-sm font-bold text-black disabled:opacity-60"
          >
            Authorize hold
          </button>
        </div>
        <ConfirmDialog
          open={confirmOpen}
          title="Authorize this delivery?"
          body={`We will place a card hold of ${formatJmdFromCents(quote.authorized_amount_cents)}. The final fare is captured after delivery.`}
          confirmLabel="Authorize"
          busy={busy}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => void confirm()}
        />
      </div>
    )
  }

  if (!booking) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black">Local delivery</h2>
            <p className="mt-1 text-sm text-muted">Track active trips or book a pickup anywhere in Jamaica.</p>
          </div>
          {enabled && (
            <button type="button" onClick={() => setBooking(true)} className="min-h-11 rounded-xl bg-boss-gold px-4 text-sm font-bold text-black">
              Book a delivery
            </button>
          )}
        </div>
        {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        {activeJobs.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card px-4 py-8 text-sm text-muted">No active deliveries.</p>
        ) : (
          <ul className="space-y-3">
            {activeJobs.map((job) => (
              <li key={job.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-black">{job.reference}</p>
                  <StatusBadge status={job.status} />
                </div>
                <p className="mt-2 text-sm text-muted">
                  {job.pickup_line} → {job.dropoff_line}
                </p>
                <p className="mt-2 text-sm">{statusMeta(job.status).next}</p>
                <Link to={`/dashboard/local-delivery/${job.id}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-boss-gold">
                  Open live tracking
                </Link>
              </li>
            ))}
          </ul>
        )}
        {pastJobs.length > 0 && (
          <section>
            <h3 className="font-bold">Recent deliveries</h3>
            <ul className="mt-2 space-y-2">
              {pastJobs.slice(0, 5).map((job) => (
                <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                  <span>{job.reference}</span>
                  <StatusBadge status={job.status} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-2xl font-black">Book local delivery</h2>
        {activeJobs.length > 0 && (
          <button type="button" onClick={() => setBooking(false)} className="min-h-11 text-sm font-semibold text-boss-gold">
            View active trips
          </button>
        )}
      </div>
      <ol className="mb-6 grid grid-cols-3 gap-2">
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={`rounded-xl px-3 py-2 text-center text-sm font-bold ${index === step ? 'bg-boss-gold text-black' : 'bg-card text-muted'}`}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>
      {error && <p className="mb-4 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      {step === 0 && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ITEM_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setItemType(type)}
                className={`min-h-12 rounded-xl border px-3 text-sm capitalize ${itemType === type ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
              >
                {type}
              </button>
            ))}
          </div>
          <label className="block text-sm">
            Packages
            <input
              type="number"
              min={1}
              value={packageCount}
              onChange={(event) => setPackageCount(Number(event.target.value) || 1)}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base"
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={isBulky} onChange={(event) => setIsBulky(event.target.checked)} className="h-5 w-5 accent-boss-gold" />
            Bulky item
          </label>
          <div className="grid grid-cols-3 gap-2">
            {['bike', 'car', 'van_truck'].map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setVehicle(tier)}
                className={`min-h-12 rounded-xl border px-3 text-sm ${vehicle === tier ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
              >
                {vehicleLabel(tier)}
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {SPEEDS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSpeed(item.id)}
                className={`min-h-16 rounded-xl border px-3 py-2 text-left text-sm ${speed === item.id ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
              >
                <span className="block font-bold">{item.label}</span>
                <span className="text-xs text-muted">{item.hint}</span>
              </button>
            ))}
          </div>
          {speed === 'scheduled' && (
            <label className="block text-sm">
              Scheduled for
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(event) => setScheduledFor(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base"
              />
            </label>
          )}
          <label className="block text-sm">
            {DELIVERY_NOTES_LABEL}
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Gate code, landmark, or who should receive the package"
              className="mt-1 min-h-24 w-full rounded-xl border border-border bg-card px-3 py-2 text-base"
            />
          </label>
          <label className="block text-sm">
            Package photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="mt-1 block w-full text-sm"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (!file) return
                void uploadDeliveryFile(file, 'package_photo')
                  .then(setPhotoKey)
                  .catch((err) => setError(getErrorMessage(err)))
              }}
            />
            {photoKey && <span className="mt-1 block text-xs text-boss-green">Photo attached.</span>}
          </label>
        </section>
      )}

      {step > 0 && (
        <section className="space-y-3">
          <p className="text-sm text-muted">Search for a place, or tap the map to drop a pin.</p>
          <DeliveryMap
            className="h-72"
            interactive
            pins={
              currentStop.lat != null && currentStop.lng != null
                ? [{ lat: currentStop.lat, lng: currentStop.lng }]
                : pins
            }
            onPick={(coords) => void pickOnMap(coords)}
          />
          <div className="flex gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search a place"
              aria-label="Search a place"
              className="min-h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base"
            />
            <button type="button" onClick={() => void runSearch()} className="min-h-11 rounded-xl bg-boss-gold px-4 text-sm font-bold text-black">
              Search
            </button>
          </div>
          {results.map((place) => (
            <button
              key={`${place.latitude}-${place.longitude}-${place.name}`}
              type="button"
              onClick={() => applyResult(place)}
              className="flex min-h-11 w-full items-start gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm"
            >
              <MapPin className="mt-0.5 h-4 w-4 text-boss-gold" />
              {placeLabel(place)}
            </button>
          ))}
          <label className="block text-sm">
            Address
            <input
              value={currentStop.line}
              onChange={(event) => setCurrentStop((prev) => ({ ...prev, line: event.target.value }))}
              className="mt-1 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base"
            />
          </label>
          {step === 2 && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  value={bossId}
                  onChange={(event) => setBossId(event.target.value)}
                  placeholder="Recipient Boss ID (optional)"
                  aria-label="Recipient Boss ID"
                  className="min-h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base"
                />
                <button type="button" onClick={() => void lookupRecipient()} className="min-h-11 rounded-xl border border-border px-3 text-sm">
                  Look up
                </button>
              </div>
              {recipient && (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Check className="h-4 w-4 text-boss-green" />
                  {recipient.display_name} · {recipient.parish}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      <div className="mt-6 flex justify-between">
        <button
          type="button"
          onClick={() => (step === 0 ? setBooking(false) : setStep((value) => value - 1))}
          className="min-h-11 rounded-xl border border-border px-4 text-sm"
        >
          Back
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void goNext()}
          className="min-h-11 rounded-xl bg-boss-gold px-5 text-sm font-bold text-black"
        >
          {step < 2 ? 'Continue' : busy ? 'Getting quote…' : 'Get quote'}
        </button>
      </div>
    </div>
  )
}
