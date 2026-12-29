import { MapPin, Store } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { createFreightHandoff, quoteDelivery, type DeliveryQuote } from '../../api/deliveries'
import { fetchSavedCards, type SavedCard } from '../../api/payments'
import { reversePlace } from '../../api/geo'
import { DeliveryMap } from '../maps/DeliveryMap'
import { ConfirmDialog } from '../delivery/ConfirmDialog'
import { useFocusTrap } from '../delivery/useFocusTrap'
import {
  PICKUP_HOURS_SUMMARY,
  PICKUP_LOCATION_LABEL,
  type FulfillmentType,
} from '../../lib/pickupLocation'
import { DELIVERY_NOTES_LABEL, formatJmdFromCents } from '../../lib/deliveryUi'
import { useCustomerData } from '../../context/CustomerDataContext'
import type { Package } from '../../types'

interface RequestDeliveryModalProps {
  packages: Package[]
  onClose: () => void
  onSubmitted: () => void
}

const WAREHOUSE = { lat: 18.0125, lng: -76.7997 }

export function RequestDeliveryModal({ packages, onClose, onSubmitted }: RequestDeliveryModalProps) {
  const { deliveryAddresses } = useCustomerData()
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('delivery')
  const [step, setStep] = useState(1)
  const [dropoff, setDropoff] = useState({ lat: 18.0179, lng: -76.8099, line: '', parish: '' })
  const [notes, setNotes] = useState('')
  const [quote, setQuote] = useState<DeliveryQuote | null>(null)
  const [cards, setCards] = useState<SavedCard[]>([])
  const [cardId, setCardId] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const ref = useFocusTrap(true, onClose)

  useEffect(() => {
    const preferred = deliveryAddresses.find((addr) => addr.is_default) ?? deliveryAddresses[0]
    if (preferred) {
      setDropoff((prev) => ({ ...prev, line: preferred.formatted || preferred.line1, parish: preferred.parish }))
    }
    void fetchSavedCards()
      .then((rows) => {
        setCards(rows)
        if (rows[0]) setCardId(rows[0].id)
      })
      .catch(() => {})
  }, [deliveryAddresses])

  async function pickDropoff(coords: { lat: number; lng: number }) {
    setDropoff((prev) => ({ ...prev, ...coords, line: prev.line || 'Pinned drop-off' }))
    try {
      const nearby = await reversePlace(coords.lat, coords.lng)
      if (nearby[0]) {
        setDropoff((prev) => ({
          ...prev,
          line: [nearby[0].name, nearby[0].street, nearby[0].parish].filter(Boolean).join(', ') || prev.line,
          parish: nearby[0].parish || prev.parish,
        }))
      }
    } catch {
      // Keep the pin if reverse lookup is unavailable.
    }
  }

  async function goQuote() {
    if (dropoff.line.trim().length < 3) {
      setError('Pin the drop-off or keep the saved address.')
      return
    }
    setLoading(true)
    setError('')
    try {
      setQuote(
        await quoteDelivery({
          pickup_lat: WAREHOUSE.lat,
          pickup_lng: WAREHOUSE.lng,
          dropoff_lat: dropoff.lat,
          dropoff_lng: dropoff.lng,
          item_type: 'freight',
          delivery_speed: 'same_day',
        }),
      )
      setStep(2)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  async function submitDelivery() {
    if (!cardId) {
      setError('Save a card before requesting delivery.')
      return
    }
    setLoading(true)
    setError('')
    try {
      await createFreightHandoff({
        package_ids: packages.map((pkg) => pkg.id),
        dropoff_label: 'Home',
        dropoff_line: dropoff.line || 'Pinned drop-off',
        dropoff_parish: dropoff.parish,
        dropoff_lat: dropoff.lat,
        dropoff_lng: dropoff.lng,
        dropoff_notes: notes,
        saved_card_id: cardId,
        delivery_speed: 'same_day',
      })
      onSubmitted()
      onClose()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
      setConfirmOpen(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-4 pb-24 sm:items-center sm:pb-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="request-delivery-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="request-delivery-title" className="text-lg font-black">
              Pickup or deliver to me
            </h3>
            <p className="mt-1 text-sm text-muted">
              {packages.length} package{packages.length === 1 ? '' : 's'} ready at the Jamaica warehouse.
            </p>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-border px-3 text-sm">
            Close
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setFulfillmentType('pickup')}
            className={`flex min-h-16 flex-1 flex-col items-center justify-center rounded-xl border p-3 text-sm ${fulfillmentType === 'pickup' ? 'border-boss-gold bg-boss-gold/10' : 'border-border'}`}
          >
            <Store className="mb-1 h-4 w-4 text-boss-gold" />
            Pickup
          </button>
          <button
            type="button"
            onClick={() => setFulfillmentType('delivery')}
            className={`flex min-h-16 flex-1 flex-col items-center justify-center rounded-xl border p-3 text-sm ${fulfillmentType === 'delivery' ? 'border-boss-gold bg-boss-gold/10' : 'border-border'}`}
          >
            <MapPin className="mb-1 h-4 w-4 text-boss-gold" />
            Deliver to me
          </button>
        </div>

        {fulfillmentType === 'pickup' ? (
          <div className="mt-4 space-y-3 text-sm">
            <p>
              Collect at <strong>{PICKUP_LOCATION_LABEL}</strong> during {PICKUP_HOURS_SUMMARY.toLowerCase()}.
            </p>
            <Link to="/dashboard/profile" className="inline-flex min-h-11 items-center font-semibold text-boss-gold">
              Manage authorized pickup persons
            </Link>
            <button type="button" onClick={onClose} className="min-h-11 w-full rounded-xl bg-boss-gold text-sm font-bold text-black">
              Keep pickup
            </button>
          </div>
        ) : step === 1 ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-muted">Pickup starts at the Jamaica warehouse. Pin your drop-off.</p>
            <DeliveryMap
              className="h-56"
              interactive
              pins={[
                { ...WAREHOUSE, color: '#eab308', label: 'Warehouse' },
                { lat: dropoff.lat, lng: dropoff.lng, color: '#22c55e', label: 'Drop-off' },
              ]}
              onPick={(coords) => void pickDropoff(coords)}
            />
            <label className="block text-sm">
              Drop-off address
              <input
                value={dropoff.line}
                onChange={(event) => setDropoff((prev) => ({ ...prev, line: event.target.value }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
              />
            </label>
            <label className="block text-sm">
              {DELIVERY_NOTES_LABEL}
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Gate code or who should receive the package"
                className="mt-1 min-h-20 w-full rounded-xl border border-border bg-background px-3 py-2 text-base"
              />
            </label>
            {error && <p className="text-sm text-red-300">{error}</p>}
            <button
              type="button"
              disabled={loading}
              onClick={() => void goQuote()}
              className="min-h-11 w-full rounded-xl bg-boss-gold text-sm font-bold text-black disabled:opacity-60"
            >
              {loading ? 'Getting quote…' : 'See delivery fee'}
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3 text-sm">
            <p className="text-2xl font-black">{quote ? formatJmdFromCents(quote.estimated_amount_cents) : ''}</p>
            <p className="text-muted">
              Card hold {quote ? formatJmdFromCents(quote.authorized_amount_cents) : ''} until delivery is captured.
            </p>
            {cards.length === 0 ? (
              <Link to="/dashboard/pay" className="inline-flex min-h-11 items-center font-semibold text-boss-gold">
                Save a card first
              </Link>
            ) : (
              <label className="block">
                Card
                <select
                  value={cardId}
                  onChange={(event) => setCardId(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
                >
                  {cards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {(card.brand || 'Card').toUpperCase()} ···· {card.last_four}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && <p className="text-sm text-red-300">{error}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(1)} className="min-h-11 flex-1 rounded-xl border border-border text-sm">
                Back
              </button>
              <button
                type="button"
                disabled={loading || !cardId}
                onClick={() => setConfirmOpen(true)}
                className="min-h-11 flex-1 rounded-xl bg-boss-gold text-sm font-bold text-black disabled:opacity-60"
              >
                Authorize delivery
              </button>
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title="Authorize this warehouse delivery?"
        body="A card hold is placed now. Payment is captured after the driver completes the drop-off."
        confirmLabel="Authorize"
        busy={loading}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void submitDelivery()}
      />
    </div>
  )
}
