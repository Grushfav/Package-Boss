import { Bike, Check, Home, MapPin, Package } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import {
  createLocalDelivery,
  fetchCommerce,
  type LocalDeliveryJob,
  type LocalDeliverySize,
} from '../../api/commerce'
import { useCustomerData } from '../../context/CustomerDataContext'
import type { DeliveryAddress } from '../../types'

const FALLBACK_SIZES: LocalDeliverySize[] = [
  { id: 'small', label: 'Small', detail: 'Up to 5 kg', fee_jmd: 500, points: 25 },
  { id: 'medium', label: 'Medium', detail: '5–15 kg', fee_jmd: 800, points: 40 },
  { id: 'large', label: 'Large', detail: 'Over 15 kg', fee_jmd: 1200, points: 60 },
]

const STEPS = ['Pickup', 'Drop-off', 'Package', 'Review']

function money(value: number) {
  return `J$${value.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function addressLine(address: DeliveryAddress) {
  return address.formatted || [address.line1, address.community, address.parish].filter(Boolean).join(', ')
}

function StepRail({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex items-center gap-2">
      {STEPS.map((label, index) => {
        const done = index < step
        const current = index === step
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                done || current ? 'bg-boss-gold text-black' : 'bg-card text-muted'
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
            </span>
            <span className={`truncate text-xs font-semibold ${current ? 'text-foreground' : 'text-muted'}`}>
              {label}
            </span>
            {index < STEPS.length - 1 && <span className="h-px flex-1 bg-border" />}
          </li>
        )
      })}
    </ol>
  )
}

export function LocalDeliveryPage() {
  const navigate = useNavigate()
  const { deliveryAddresses } = useCustomerData()
  const [step, setStep] = useState(0)
  const [sizes, setSizes] = useState<LocalDeliverySize[]>(FALLBACK_SIZES)
  const [wallet, setWallet] = useState<number | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [pickupLabel, setPickupLabel] = useState('Pickup')
  const [pickupLine, setPickupLine] = useState('')
  const [dropoffLabel, setDropoffLabel] = useState('Drop-off')
  const [dropoffLine, setDropoffLine] = useState('')
  const [sizeId, setSizeId] = useState('medium')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [paying, setPaying] = useState(false)
  const [job, setJob] = useState<LocalDeliveryJob | null>(null)

  useEffect(() => {
    void fetchCommerce()
      .then((summary) => {
        setEnabled(summary.local_delivery_enabled)
        setWallet(summary.wallet_balance_jmd)
        if (summary.sizes.length) setSizes(summary.sizes)
        if (summary.active_delivery) setJob(summary.active_delivery)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!job || job.status === 'delivered' || job.status === 'cancelled') return
    const timer = window.setInterval(() => {
      void fetchCommerce()
        .then((summary) => {
          const updated = summary.recent_deliveries.find((item) => item.id === job.id)
          if (updated) setJob(updated)
          setWallet(summary.wallet_balance_jmd)
        })
        .catch(() => {})
    }, 8000)
    return () => window.clearInterval(timer)
  }, [job])

  const size = sizes.find((item) => item.id === sizeId) ?? sizes[1] ?? sizes[0]
  const defaultAddress = deliveryAddresses.find((item) => item.is_default) ?? deliveryAddresses[0]

  function useAddress(target: 'pickup' | 'dropoff', address: DeliveryAddress) {
    const line = addressLine(address)
    if (target === 'pickup') {
      setPickupLabel(address.label || 'Saved address')
      setPickupLine(line)
    } else {
      setDropoffLabel(address.label || 'Saved address')
      setDropoffLine(line)
    }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setError('This browser cannot share a location. Enter the address instead.')
      return
    }
    setError('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const line = `Current location (${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)})`
        setDropoffLabel('Current location')
        setDropoffLine(line)
      },
      () => setError('Location permission was denied. Enter the drop-off address instead.'),
    )
  }

  function goNext() {
    setError('')
    if (step === 0 && pickupLine.trim().length < 3) {
      setError('Enter a pickup address.')
      return
    }
    if (step === 1 && dropoffLine.trim().length < 3) {
      setError('Enter a drop-off address.')
      return
    }
    if (step === 1 && pickupLine.trim().toLowerCase() === dropoffLine.trim().toLowerCase()) {
      setError('Pickup and drop-off need to be different places.')
      return
    }
    setStep((current) => Math.min(current + 1, 3))
  }

  async function pay() {
    setPaying(true)
    setError('')
    try {
      const result = await createLocalDelivery({
        pickup_label: pickupLabel,
        pickup_line: pickupLine.trim(),
        dropoff_label: dropoffLabel,
        dropoff_line: dropoffLine.trim(),
        size: size.id,
        notes: notes.trim(),
      })
      setWallet(result.wallet_balance_jmd)
      setJob(result.delivery)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setPaying(false)
    }
  }

  if (!enabled && !job) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h2 className="text-lg font-bold uppercase tracking-wide">Local delivery</h2>
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted">
          Local delivery is turned off right now. You can still track packages and use your wallet.
        </p>
        <Link to="/dashboard" className="text-sm font-semibold text-boss-gold">
          Back to dashboard
        </Link>
      </div>
    )
  }

  if (job) {
    const delivered = job.status === 'delivered'
    const steps = [
      { label: 'Order confirmed', done: true },
      { label: 'Picked up', done: job.status === 'picked_up' || job.status === 'en_route' || delivered },
      { label: 'En route', done: job.status === 'en_route' || delivered },
      { label: 'Delivered', done: delivered },
    ]
    if (delivered) {
      return (
        <div className="mx-auto max-w-md space-y-6 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-boss-green/15 text-boss-green">
            <Check className="h-8 w-8" />
          </div>
          <div>
            <h2 className="text-2xl font-black">Delivery complete</h2>
            <p className="mt-2 text-sm text-muted">Your package has been delivered. {job.reference}</p>
          </div>
          <p className="text-sm font-semibold text-boss-gold">Earned points +{job.points_earned}</p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="rounded-full bg-boss-gold px-4 py-3 text-sm font-bold text-black"
          >
            Back to dashboard
          </button>
          <div className="rounded-xl border border-border bg-card px-4 py-3 text-left text-sm">
            <p>
              <span className="text-muted">Pickup · </span>
              {job.pickup_line}
            </p>
            <p className="mt-2">
              <span className="text-muted">Drop-off · </span>
              {job.dropoff_line}
            </p>
          </div>
        </div>
      )
    }
    return (
      <div className="mx-auto max-w-lg space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-boss-gold">{job.reference}</p>
          <h2 className="mt-1 text-2xl font-black">On the way</h2>
          <p className="mt-1 text-sm text-muted">Your package is booked. We'll update each step here.</p>
        </div>
        <ol className="space-y-3">
          {steps.map((item) => (
            <li key={item.label} className="flex items-center gap-3 text-sm">
              <span
                className={`h-2.5 w-2.5 rounded-full ${item.done ? 'bg-boss-gold' : 'bg-border'}`}
              />
              <span className={item.done ? 'font-semibold' : 'text-muted'}>{item.label}</span>
            </li>
          ))}
        </ol>
        <div className="rounded-xl border border-border bg-card p-4 text-sm">
          <p>
            <span className="text-muted">Pickup · </span>
            {job.pickup_line}
          </p>
          <p className="mt-2">
            <span className="text-muted">Drop-off · </span>
            {job.dropoff_line}
          </p>
          <p className="mt-2 font-semibold">Paid {money(job.fee_jmd)} · +{job.points_earned} points</p>
        </div>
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

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-4 flex items-center gap-2">
        <Bike className="h-5 w-5 text-boss-gold" />
        <h2 className="text-lg font-bold uppercase tracking-wide">Local delivery</h2>
      </div>
      <StepRail step={step} />
      {error && <p className="mb-4 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p>}

      {step === 0 && (
        <section className="space-y-4">
          <div>
            <h3 className="text-xl font-black">Pickup location</h3>
            <p className="mt-1 text-sm text-muted">Where should we pick up your package?</p>
          </div>
          <input
            value={pickupLine}
            onChange={(event) => {
              setPickupLine(event.target.value)
              setPickupLabel('Entered address')
            }}
            placeholder="Search or enter address"
            className="w-full rounded-xl border border-border bg-card px-4 py-3 text-sm"
          />
          {defaultAddress && (
            <button
              type="button"
              onClick={() => useAddress('pickup', defaultAddress)}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left"
            >
              <Home className="mt-0.5 h-4 w-4 text-boss-gold" />
              <span>
                <span className="block text-sm font-semibold">My address</span>
                <span className="block text-xs text-muted">{addressLine(defaultAddress)}</span>
              </span>
            </button>
          )}
          {deliveryAddresses
            .filter((item) => item.id !== defaultAddress?.id)
            .map((address) => (
              <button
                key={address.id}
                type="button"
                onClick={() => useAddress('pickup', address)}
                className="flex w-full items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left"
              >
                <MapPin className="mt-0.5 h-4 w-4 text-boss-gold" />
                <span>
                  <span className="block text-sm font-semibold">{address.label}</span>
                  <span className="block text-xs text-muted">{addressLine(address)}</span>
                </span>
              </button>
            ))}
        </section>
      )}

      {step === 1 && (
        <section className="space-y-4">
          <div>
            <h3 className="text-xl font-black">Drop-off location</h3>
            <p className="mt-1 text-sm text-muted">Where should we deliver your package?</p>
          </div>
          <input
            value={dropoffLine}
            onChange={(event) => {
              setDropoffLine(event.target.value)
              setDropoffLabel('Entered address')
            }}
            placeholder="Search or enter address"
            className="w-full rounded-xl border border-border bg-card px-4 py-3 text-sm"
          />
          <button
            type="button"
            onClick={useCurrentLocation}
            className="flex w-full items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left"
          >
            <MapPin className="mt-0.5 h-4 w-4 text-boss-gold" />
            <span>
              <span className="block text-sm font-semibold">Use current location</span>
              <span className="block text-xs text-muted">Share this device's location</span>
            </span>
          </button>
          {deliveryAddresses.map((address) => (
            <button
              key={address.id}
              type="button"
              onClick={() => useAddress('dropoff', address)}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left"
            >
              <Home className="mt-0.5 h-4 w-4 text-boss-gold" />
              <span>
                <span className="block text-sm font-semibold">{address.label}</span>
                <span className="block text-xs text-muted">{addressLine(address)}</span>
              </span>
            </button>
          ))}
        </section>
      )}

      {step === 2 && (
        <section className="space-y-4">
          <div>
            <h3 className="text-xl font-black">Package details</h3>
            <p className="mt-1 text-sm text-muted">Tell us about the package.</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {sizes.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSizeId(item.id)}
                className={`rounded-xl border px-2 py-4 text-center ${
                  size.id === item.id ? 'border-boss-gold bg-boss-gold/10' : 'border-border bg-card'
                }`}
              >
                <Package className="mx-auto h-5 w-5 text-boss-gold" />
                <span className="mt-2 block text-sm font-bold">{item.label}</span>
                <span className="mt-1 block text-[11px] text-muted">{item.detail}</span>
                <span className="mt-2 block text-xs font-semibold">{money(item.fee_jmd)}</span>
              </button>
            ))}
          </div>
          <label className="block text-sm">
            <span className="font-semibold">Notes</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Any special instructions?"
              className="mt-2 w-full rounded-xl border border-border bg-card px-4 py-3 text-sm"
            />
          </label>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4">
          <h3 className="text-xl font-black">Review your delivery</h3>
          <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
            <p>
              <span className="block text-xs uppercase tracking-wider text-muted">Pickup</span>
              {pickupLine}
            </p>
            <p>
              <span className="block text-xs uppercase tracking-wider text-muted">Drop-off</span>
              {dropoffLine}
            </p>
            <p>
              <span className="block text-xs uppercase tracking-wider text-muted">Package</span>
              {size.label} · {size.detail}
              {notes ? ` · ${notes}` : ''}
            </p>
            <p className="flex items-center justify-between border-t border-border pt-3">
              <span className="text-muted">Estimated fee</span>
              <span className="text-lg font-black">{money(size.fee_jmd)}</span>
            </p>
            <p className="text-xs text-muted">
              Pays from your wallet
              {wallet != null ? ` (${money(wallet)} available)` : ''}. You earn {size.points} points,{' '}
              {5}% of this fee.
            </p>
          </div>
          {wallet != null && wallet < size.fee_jmd && (
            <Link to="/dashboard/wallet" className="block text-sm font-semibold text-boss-gold">
              Add funds before you confirm →
            </Link>
          )}
        </section>
      )}

      <div className="mt-6 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => (step === 0 ? navigate('/dashboard') : setStep((current) => current - 1))}
          className="rounded-full border border-border px-4 py-2.5 text-sm font-semibold"
        >
          Back
        </button>
        {step < 3 ? (
          <button
            type="button"
            onClick={goNext}
            className="rounded-full bg-boss-gold px-5 py-2.5 text-sm font-bold text-black"
          >
            Continue
          </button>
        ) : (
          <button
            type="button"
            disabled={paying}
            onClick={() => void pay()}
            className="rounded-full bg-boss-gold px-5 py-2.5 text-sm font-bold text-black disabled:opacity-60"
          >
            {paying ? 'Paying…' : 'Confirm & pay'}
          </button>
        )}
      </div>
    </div>
  )
}
