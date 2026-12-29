import { MapPin, Store } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import { createFreightHandoff, quoteDelivery, type DeliveryQuote } from '../../api/deliveries'
import { fetchSavedCards, type SavedCard } from '../../api/payments'
import { reversePlace } from '../../api/geo'
import { DeliveryMap } from '../maps/DeliveryMap'
import {
  PICKUP_HOURS_SUMMARY,
  PICKUP_LOCATION_LABEL,
  type FulfillmentType,
} from '../../lib/pickupLocation'
import { useCustomerData } from '../../context/CustomerDataContext'
import type { Package } from '../../types'
import { Button } from '../ui/Button'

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
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold uppercase tracking-wide">Pickup or deliver to me</h3>
            <p className="mt-1 text-sm text-muted">
              {packages.length} package{packages.length === 1 ? '' : 's'} ready at the Jamaica warehouse.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-muted">
            Close
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setFulfillmentType('pickup')}
            className={`flex-1 rounded-xl border p-3 text-sm ${fulfillmentType === 'pickup' ? 'border-boss-gold bg-boss-gold/10' : 'border-border'}`}
          >
            <Store className="mb-1 h-4 w-4 text-boss-gold" />
            Pickup
          </button>
          <button
            type="button"
            onClick={() => setFulfillmentType('delivery')}
            className={`flex-1 rounded-xl border p-3 text-sm ${fulfillmentType === 'delivery' ? 'border-boss-gold bg-boss-gold/10' : 'border-border'}`}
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
            <Link to="/dashboard/profile" className="font-semibold text-boss-gold">
              Manage authorized pickup persons →
            </Link>
            <Button type="button" onClick={onClose}>
              Keep pickup
            </Button>
          </div>
        ) : step === 1 ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-muted">Pickup is filled from the Jamaica warehouse. Pin your drop-off.</p>
            <DeliveryMap
              className="h-56"
              interactive
              pins={[
                { ...WAREHOUSE, color: '#eab308' },
                { lat: dropoff.lat, lng: dropoff.lng, color: '#22c55e' },
              ]}
              onPick={(coords) => void pickDropoff(coords)}
            />
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Gate code or drop-off notes"
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            {error && <p className="text-sm text-red-400">{error}</p>}
            <Button type="button" disabled={loading} onClick={() => void goQuote()}>
              {loading ? 'Quoting…' : 'Continue'}
            </Button>
          </div>
        ) : (
          <div className="mt-4 space-y-3 text-sm">
            <p>
              Hold {quote ? `J$${quote.authorized_jmd.toFixed(0)}` : ''} for internal-priority dispatch.
            </p>
            {cards.length === 0 ? (
              <Link to="/dashboard/pay" className="font-semibold text-boss-gold">
                Save a card first →
              </Link>
            ) : (
              <select value={cardId} onChange={(event) => setCardId(event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2">
                {cards.map((card) => (
                  <option key={card.id} value={card.id}>
                    {(card.brand || 'Card').toUpperCase()} ···· {card.last_four}
                  </option>
                ))}
              </select>
            )}
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button type="button" disabled={loading} onClick={() => void submitDelivery()}>
                {loading ? 'Authorizing…' : 'Authorize delivery'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
