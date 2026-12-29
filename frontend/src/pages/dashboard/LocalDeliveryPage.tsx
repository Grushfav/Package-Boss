import { Check, MapPin } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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
import { DeliveryMap } from '../../components/maps/DeliveryMap'

const STEPS = ['Item', 'Pickup', 'Drop-off']
const ITEM_TYPES = ['documents', 'food', 'electronics', 'clothing', 'hardware', 'other']
const SPEEDS = [
  { id: 'immediate', label: 'Immediate' },
  { id: 'same_day', label: 'Same day' },
  { id: 'scheduled', label: 'Scheduled' },
]

function money(cents: number) {
  return `J$${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

interface StopState {
  label: string
  line: string
  parish: string
  lat: number | null
  lng: number | null
}

const emptyStop = (label: string): StopState => ({ label, line: '', parish: '', lat: null, lng: null })

export function LocalDeliveryPage() {
  const navigate = useNavigate()
  const [enabled, setEnabled] = useState(true)
  const [step, setStep] = useState(0)
  const [itemType, setItemType] = useState('other')
  const [packageCount, setPackageCount] = useState(1)
  const [isBulky, setIsBulky] = useState(false)
  const [vehicle, setVehicle] = useState('bike')
  const [speed, setSpeed] = useState('immediate')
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
  const [job, setJob] = useState<DeliveryJob | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void fetchCommerce()
      .then((summary) => setEnabled(summary.local_delivery_enabled))
      .catch(() => {})
    void fetchMyDeliveries()
      .then((rows) => {
        const active = rows.find((row) => !['completed', 'cancelled'].includes(row.status))
        if (active) setJob(active)
      })
      .catch(() => {})
    void fetchSavedCards()
      .then((rows) => {
        setCards(rows)
        if (rows[0]) setCardId(rows[0].id)
      })
      .catch(() => {})
  }, [])

  const currentStop = step === 1 ? pickup : dropoff
  const setCurrentStop = step === 1 ? setPickup : setDropoff

  async function runSearch() {
    setError('')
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
      setError('Choose a pickup pin on the map.')
      return
    }
    if (step === 2 && (dropoff.lat == null || dropoff.lng == null || dropoff.line.trim().length < 3)) {
      setError('Choose a drop-off pin on the map.')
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
      setJob(created)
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

  if (!enabled && !job) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h2 className="text-lg font-bold uppercase tracking-wide">Local delivery</h2>
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted">
          Local delivery is turned off right now.
        </p>
      </div>
    )
  }

  if (job) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{job.reference}</p>
        <h2 className="text-2xl font-black">Track delivery</h2>
        <p className="text-sm text-muted">{job.status.replaceAll('_', ' ')}</p>
        {job.pod_code && (
          <p className="rounded-xl border border-boss-gold/40 bg-boss-gold/10 px-4 py-3 text-sm font-bold">
            POD code {job.pod_code}
          </p>
        )}
        <Link to={`/dashboard/local-delivery/${job.id}`} className="inline-block text-sm font-semibold text-boss-gold">
          Open live tracking →
        </Link>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="rounded-full bg-boss-gold px-4 py-3 text-sm font-bold text-black"
        >
          Back to dashboard
        </button>
      </div>
    )
  }

  if (quote) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h2 className="text-xl font-black">Review and authorize</h2>
        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}
        <div className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
          <p>{pickup.line}</p>
          <p>{dropoff.line}</p>
          {recipient && (
            <p className="text-muted">
              Recipient {recipient.display_name} · {recipient.parish}
            </p>
          )}
          <p className="font-black">{money(quote.estimated_amount_cents)}</p>
          <p className="text-xs text-muted">Card hold {money(quote.authorized_amount_cents)} until delivery is captured.</p>
        </div>
        {cards.length === 0 ? (
          <Link to="/dashboard/pay" className="text-sm font-semibold text-boss-gold">
            Save a card before booking →
          </Link>
        ) : (
          <select
            value={cardId}
            onChange={(event) => setCardId(event.target.value)}
            className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
          >
            {cards.map((card) => (
              <option key={card.id} value={card.id}>
                {(card.brand || 'Card').toUpperCase()} ···· {card.last_four}
              </option>
            ))}
          </select>
        )}
        <div className="flex justify-between gap-3">
          <button type="button" onClick={() => setQuote(null)} className="rounded-full border border-border px-4 py-2 text-sm">
            Back
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className="rounded-full bg-boss-gold px-5 py-2 text-sm font-bold text-black disabled:opacity-60"
          >
            {busy ? 'Authorizing…' : 'Authorize hold'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="mb-4 text-lg font-bold uppercase tracking-wide">Local delivery</h2>
      <ol className="mb-6 flex gap-2">
        {STEPS.map((label, index) => (
          <li key={label} className={`flex-1 rounded-full px-3 py-1 text-center text-xs font-bold ${index === step ? 'bg-boss-gold text-black' : 'bg-card text-muted'}`}>
            {label}
          </li>
        ))}
      </ol>
      {error && <p className="mb-4 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}

      {step === 0 && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ITEM_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setItemType(type)}
                className={`rounded-xl border px-3 py-3 text-sm capitalize ${itemType === type ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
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
              className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isBulky} onChange={(event) => setIsBulky(event.target.checked)} />
            Bulky item
          </label>
          <div className="grid grid-cols-3 gap-2">
            {['bike', 'car', 'van_truck'].map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setVehicle(tier)}
                className={`rounded-xl border px-3 py-3 text-sm ${vehicle === tier ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
              >
                {tier.replace('_', '/')}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {SPEEDS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSpeed(item.id)}
                className={`rounded-xl border px-3 py-3 text-sm ${speed === item.id ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'}`}
              >
                {item.label}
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
                className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2"
              />
            </label>
          )}
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes for the driver"
            className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
          />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              void uploadDeliveryFile(file, 'package_photo')
                .then(setPhotoKey)
                .catch((err) => setError(getErrorMessage(err)))
            }}
          />
        </section>
      )}

      {step > 0 && (
        <section className="space-y-3">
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
              placeholder="Search a place, then drop the pin"
              className="flex-1 rounded-xl border border-border bg-card px-3 py-2 text-sm"
            />
            <button type="button" onClick={() => void runSearch()} className="rounded-xl bg-boss-gold px-3 text-sm font-bold text-black">
              Search
            </button>
          </div>
          {results.map((place) => (
            <button
              key={`${place.latitude}-${place.longitude}-${place.name}`}
              type="button"
              onClick={() => applyResult(place)}
              className="flex w-full items-start gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm"
            >
              <MapPin className="mt-0.5 h-4 w-4 text-boss-gold" />
              {placeLabel(place)}
            </button>
          ))}
          <input
            value={currentStop.line}
            onChange={(event) => setCurrentStop((prev) => ({ ...prev, line: event.target.value }))}
            placeholder="Address label"
            className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
          />
          {step === 2 && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  value={bossId}
                  onChange={(event) => setBossId(event.target.value)}
                  placeholder="Recipient Boss ID (optional)"
                  className="flex-1 rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
                <button type="button" onClick={() => void lookupRecipient()} className="rounded-xl border border-border px-3 text-sm">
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
          onClick={() => (step === 0 ? navigate('/dashboard') : setStep((value) => value - 1))}
          className="rounded-full border border-border px-4 py-2 text-sm"
        >
          Back
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void goNext()}
          className="rounded-full bg-boss-gold px-5 py-2 text-sm font-bold text-black"
        >
          {step < 2 ? 'Continue' : busy ? 'Quoting…' : 'Get quote'}
        </button>
      </div>
    </div>
  )
}
