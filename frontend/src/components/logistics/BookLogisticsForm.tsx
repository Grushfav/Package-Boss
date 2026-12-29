import { Banknote, Bike, Car, Clock, CreditCard, Truck, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getErrorMessage } from '../../api/client'
import {
  createLogisticsJob,
  estimateLogisticsFee,
  LOGISTICS_DELIVERY_SPEEDS,
  LOGISTICS_ITEM_CATEGORIES,
  LOGISTICS_PAYMENT_METHODS,
  LOGISTICS_VEHICLE_TYPES,
  type InlineAddressPayload,
  type LogisticsDeliverySpeed,
  type LogisticsPaymentMethod,
  type LogisticsVehicleType,
} from '../../api/logisticsJobs'
import { useAuth } from '../../context/AuthContext'
import { useCustomerData } from '../../context/CustomerDataContext'
import { formatJmd } from '../../lib/money'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { emptyInlineAddress, type InlineAddressFormValues } from '../../lib/logisticsUi'
import { LogisticsAddressFields } from './LogisticsAddressFields'

type AddressMode = 'saved' | 'new'

const VEHICLE_OPTION_DETAILS: Record<LogisticsVehicleType, { icon: typeof Bike; description: string }> = {
  bike: { icon: Bike, description: 'Small items up to 10 lbs' },
  car: { icon: Car, description: '10 lbs and above' },
  truck: { icon: Truck, description: 'Heavy or bulk — we confirm pricing' },
}

const selectClass =
  'min-h-11 w-full rounded-lg border border-border bg-input px-4 py-3 text-base text-foreground focus:border-boss-gold focus:outline-none focus:ring-2 focus:ring-boss-gold'

function inlinePayload(values: InlineAddressFormValues, fallbackLabel: string): InlineAddressPayload {
  return {
    label: values.label.trim() || fallbackLabel,
    recipient_name: values.recipient_name.trim() || undefined,
    line1: values.line1.trim(),
    line2: values.line2.trim() || undefined,
    community: values.community.trim() || undefined,
    parish: values.parish,
    contact_number: values.contact_number.trim(),
    delivery_notes: values.delivery_notes.trim() || undefined,
  }
}

function parishFromSaved(addresses: { id: string; parish: string }[], id: string): string {
  return addresses.find((addr) => addr.id === id)?.parish ?? ''
}

function AddressPicker({
  title,
  mode,
  onMode,
  addresses,
  addressId,
  onAddressId,
  inline,
  onInline,
  parishes,
  contactNumber,
  idPrefix,
  errors,
}: {
  title: string
  mode: AddressMode
  onMode: (mode: AddressMode) => void
  addresses: { id: string; label: string; parish: string; formatted?: string }[]
  addressId: string
  onAddressId: (id: string) => void
  inline: InlineAddressFormValues
  onInline: (values: InlineAddressFormValues) => void
  parishes: string[]
  contactNumber?: string
  idPrefix: string
  errors: Partial<Record<keyof InlineAddressFormValues, string>>
}) {
  const selected = addresses.find((addr) => addr.id === addressId)
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-bold uppercase tracking-wide">{title}</h3>
        {addresses.length > 0 && (
          <div className="flex rounded-lg border border-border p-1" role="group" aria-label={`${title} address source`}>
            <button
              type="button"
              className={`min-h-11 rounded-md px-3 text-sm font-semibold ${
                mode === 'saved' ? 'bg-boss-gold/15 text-boss-gold' : 'text-muted'
              }`}
              aria-pressed={mode === 'saved'}
              onClick={() => onMode('saved')}
            >
              Saved
            </button>
            <button
              type="button"
              className={`min-h-11 rounded-md px-3 text-sm font-semibold ${
                mode === 'new' ? 'bg-boss-gold/15 text-boss-gold' : 'text-muted'
              }`}
              aria-pressed={mode === 'new'}
              onClick={() => onMode('new')}
            >
              New address
            </button>
          </div>
        )}
      </div>
      {mode === 'saved' && addresses.length > 0 ? (
        <div className="space-y-2">
          <label htmlFor={`${idPrefix}-saved`} className="block text-xs font-medium uppercase tracking-wider text-muted">
            Saved address
          </label>
          <select
            id={`${idPrefix}-saved`}
            value={addressId}
            onChange={(e) => onAddressId(e.target.value)}
            className={selectClass}
          >
            {addresses.map((addr) => (
              <option key={addr.id} value={addr.id}>
                {addr.label} — {addr.parish}
              </option>
            ))}
          </select>
          {selected?.formatted && <p className="text-sm text-muted">{selected.formatted}</p>}
        </div>
      ) : (
        <LogisticsAddressFields
          idPrefix={idPrefix}
          values={inline}
          onChange={onInline}
          parishes={parishes}
          defaultContactNumber={contactNumber}
          defaultLabel={title}
          errors={errors}
        />
      )}
    </section>
  )
}

export function BookLogisticsForm() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { deliveryAddresses, parishes } = useCustomerData()

  const [pickupMode, setPickupMode] = useState<AddressMode>('saved')
  const [dropoffMode, setDropoffMode] = useState<AddressMode>('saved')
  const [pickupAddressId, setPickupAddressId] = useState('')
  const [dropoffAddressId, setDropoffAddressId] = useState('')
  const [pickupInline, setPickupInline] = useState(() => ({
    ...emptyInlineAddress(),
    label: 'Pickup',
    contact_number: user?.contact_number ?? '',
  }))
  const [dropoffInline, setDropoffInline] = useState(() => ({
    ...emptyInlineAddress(),
    label: 'Drop-off',
    contact_number: user?.contact_number ?? '',
  }))
  const [itemDescription, setItemDescription] = useState('Documents')
  const [vehicleType, setVehicleType] = useState<LogisticsVehicleType>('bike')
  const [deliverySpeed, setDeliverySpeed] = useState<LogisticsDeliverySpeed>('immediate')
  const [paymentMethod, setPaymentMethod] = useState<LogisticsPaymentMethod>('cash')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{
    item?: string
    pickup?: Partial<Record<keyof InlineAddressFormValues, string>>
    dropoff?: Partial<Record<keyof InlineAddressFormValues, string>>
  }>({})
  const [loading, setLoading] = useState(false)

  const savedPickupId =
    pickupAddressId ||
    deliveryAddresses.find((a) => a.is_default)?.id ||
    deliveryAddresses[0]?.id ||
    ''
  const savedDropoffId =
    dropoffAddressId ||
    deliveryAddresses.find((a) => a.id !== savedPickupId)?.id ||
    savedPickupId
  const resolvedPickupMode: AddressMode = deliveryAddresses.length === 0 ? 'new' : pickupMode
  const resolvedDropoffMode: AddressMode = deliveryAddresses.length === 0 ? 'new' : dropoffMode

  const feeEstimate = useMemo(() => {
    const pickupParish =
      resolvedPickupMode === 'saved' ? parishFromSaved(deliveryAddresses, savedPickupId) : pickupInline.parish
    const dropoffParish =
      resolvedDropoffMode === 'saved' ? parishFromSaved(deliveryAddresses, savedDropoffId) : dropoffInline.parish
    if (!pickupParish || !dropoffParish) {
      return { feeJmd: null as number | null, feePendingQuote: false }
    }
    return estimateLogisticsFee(pickupParish, dropoffParish)
  }, [
    deliveryAddresses,
    dropoffInline.parish,
    pickupInline.parish,
    resolvedDropoffMode,
    resolvedPickupMode,
    savedDropoffId,
    savedPickupId,
  ])

  const feeLabel =
    vehicleType === 'truck'
      ? 'Quote after review'
      : feeEstimate.feePendingQuote
        ? 'Quote after review'
        : feeEstimate.feeJmd != null
          ? formatJmd(feeEstimate.feeJmd)
          : 'Select both parishes'

  function validate() {
    const next: typeof fieldErrors = { pickup: {}, dropoff: {} }
    if (!itemDescription.trim()) next.item = 'Tell us what you are sending.'
    if (resolvedPickupMode === 'new') {
      if (!pickupInline.line1.trim()) next.pickup!.line1 = 'Enter the pickup street address.'
      if (!pickupInline.parish) next.pickup!.parish = 'Choose the pickup parish.'
      if (!pickupInline.contact_number.trim()) next.pickup!.contact_number = 'Enter a pickup contact number.'
    }
    if (resolvedDropoffMode === 'new') {
      if (!dropoffInline.line1.trim()) next.dropoff!.line1 = 'Enter the drop-off street address.'
      if (!dropoffInline.parish) next.dropoff!.parish = 'Choose the drop-off parish.'
      if (!dropoffInline.contact_number.trim()) next.dropoff!.contact_number = 'Enter a drop-off contact number.'
    }
    if (resolvedPickupMode === 'saved' && resolvedDropoffMode === 'saved' && savedPickupId && savedPickupId === savedDropoffId) {
      setError('Pickup and drop-off must be different addresses.')
      setFieldErrors(next)
      return false
    }
    setFieldErrors(next)
    const hasFieldError =
      Boolean(next.item) ||
      Object.keys(next.pickup ?? {}).length > 0 ||
      Object.keys(next.dropoff ?? {}).length > 0
    if (hasFieldError) {
      setError('Check the highlighted fields and try again.')
      return false
    }
    return true
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!validate()) return

    setLoading(true)
    try {
      const payload: Parameters<typeof createLogisticsJob>[0] = {
        item_description: itemDescription.trim(),
        vehicle_type: vehicleType,
        delivery_speed: deliverySpeed,
        payment_method: paymentMethod,
        notes: notes.trim() || undefined,
      }

      if (resolvedPickupMode === 'saved') payload.pickup_address_id = savedPickupId
      else payload.pickup_address = inlinePayload(pickupInline, 'Pickup')

      if (resolvedDropoffMode === 'saved') payload.dropoff_address_id = savedDropoffId
      else payload.dropoff_address = inlinePayload(dropoffInline, 'Drop-off')

      await createLogisticsJob(payload)
      navigate('/dashboard/logistics', { replace: true, state: { booked: true } })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.7fr)]">
      <div className="space-y-5">
        <AddressPicker
          title="Pickup"
          mode={resolvedPickupMode}
          onMode={setPickupMode}
          addresses={deliveryAddresses}
          addressId={savedPickupId}
          onAddressId={setPickupAddressId}
          inline={pickupInline}
          onInline={setPickupInline}
          parishes={parishes}
          contactNumber={user?.contact_number}
          idPrefix="pickup"
          errors={fieldErrors.pickup ?? {}}
        />
        <AddressPicker
          title="Drop-off"
          mode={resolvedDropoffMode}
          onMode={setDropoffMode}
          addresses={deliveryAddresses}
          addressId={savedDropoffId}
          onAddressId={setDropoffAddressId}
          inline={dropoffInline}
          onInline={setDropoffInline}
          parishes={parishes}
          contactNumber={user?.contact_number}
          idPrefix="dropoff"
          errors={fieldErrors.dropoff ?? {}}
        />

        <section className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="text-sm font-bold uppercase tracking-wide">What are we moving?</h3>
          <Input
            id="item-description"
            label="Item description"
            value={itemDescription}
            onChange={(e) => setItemDescription(e.target.value)}
            placeholder="Documents, a small appliance, groceries…"
            error={fieldErrors.item}
            required
            className="text-base"
          />
          <div className="flex flex-wrap gap-2">
            {LOGISTICS_ITEM_CATEGORIES.map((option) => {
              const selected = itemDescription.trim().toLowerCase() === option.label.toLowerCase()
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setItemDescription(option.label)}
                  className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${
                    selected
                      ? 'border-boss-gold bg-boss-gold/15 text-boss-gold'
                      : 'border-border text-muted hover:border-boss-gold/40 hover:text-foreground'
                  }`}
                >
                  {option.label}
                </button>
              )
            })}
          </div>

          <fieldset>
            <legend className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">Vehicle size</legend>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Vehicle size">
              {LOGISTICS_VEHICLE_TYPES.map((option) => {
                const selected = vehicleType === option.value
                const Icon = VEHICLE_OPTION_DETAILS[option.value].icon
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setVehicleType(option.value)}
                    className={`flex min-h-11 items-start gap-3 rounded-xl border px-3 py-3 text-left ${
                      selected ? 'border-boss-gold bg-boss-gold/10' : 'border-border hover:border-boss-gold/30'
                    }`}
                  >
                    <Icon className={`mt-0.5 h-5 w-5 ${selected ? 'text-boss-gold' : 'text-muted'}`} aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {option.weightLabel} · {VEHICLE_OPTION_DETAILS[option.value].description}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">When do you need it?</legend>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Delivery timing">
              {LOGISTICS_DELIVERY_SPEEDS.map((option) => {
                const selected = deliverySpeed === option.value
                const Icon = option.value === 'immediate' ? Zap : Clock
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setDeliverySpeed(option.value)}
                    className={`flex min-h-11 items-start gap-3 rounded-xl border px-3 py-3 text-left ${
                      selected ? 'border-boss-gold bg-boss-gold/10' : 'border-border hover:border-boss-gold/30'
                    }`}
                  >
                    <Icon className={`mt-0.5 h-5 w-5 ${selected ? 'text-boss-gold' : 'text-muted'}`} aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="mt-0.5 block text-xs text-muted">{option.description}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">Payment</legend>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Payment method">
              {LOGISTICS_PAYMENT_METHODS.map((option) => {
                const selected = paymentMethod === option.value
                const disabled = 'disabled' in option && option.disabled
                const Icon = option.value === 'cash' ? Banknote : CreditCard
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-disabled={disabled}
                    disabled={disabled}
                    onClick={() => {
                      if (!disabled) setPaymentMethod(option.value)
                    }}
                    className={`flex min-h-11 items-start gap-3 rounded-xl border px-3 py-3 text-left ${
                      disabled
                        ? 'cursor-not-allowed border-border/60 opacity-60'
                        : selected
                          ? 'border-boss-gold bg-boss-gold/10'
                          : 'border-border hover:border-boss-gold/30'
                    }`}
                  >
                    <Icon className={`mt-0.5 h-5 w-5 ${selected ? 'text-boss-gold' : 'text-muted'}`} aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="mt-0.5 block text-xs text-muted">{option.description}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          <Input
            id="job-notes"
            label="Special instructions (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Fragile, call on arrival, gate code…"
            className="text-base"
          />
        </section>
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-2xl border border-boss-gold/30 bg-card p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Estimated fee</p>
          <p className="mt-2 text-3xl font-black tabular-nums text-foreground">{feeLabel}</p>
          <p className="mt-2 text-sm text-muted">
            Kingston, St. Andrew, and St. Catherine routes are J$800. Other island routes are quoted before a driver is assigned.
            Cash is collected on delivery.
          </p>
          {error && (
            <p className="mt-4 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-400" role="alert">
              {error}
            </p>
          )}
          <div className="mt-5 flex flex-col gap-2">
            <Button type="submit" className="min-h-11" disabled={loading} fullWidth>
              {loading ? 'Booking…' : 'Book this delivery'}
            </Button>
            <Button type="button" variant="outline" className="min-h-11" fullWidth onClick={() => navigate('/dashboard/logistics')}>
              Back to deliveries
            </Button>
          </div>
        </div>
      </aside>
    </form>
  )
}
