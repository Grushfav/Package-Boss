import type { InlineAddressFormValues } from '../../lib/logisticsUi'
import { Input } from '../ui/Input'

const selectClass =
  'min-h-11 w-full rounded-lg border border-border bg-input px-4 py-3 text-base text-foreground focus:border-boss-gold focus:outline-none focus:ring-2 focus:ring-boss-gold'

interface LogisticsAddressFieldsProps {
  idPrefix: string
  values: InlineAddressFormValues
  onChange: (values: InlineAddressFormValues) => void
  parishes: string[]
  defaultContactNumber?: string
  defaultLabel?: string
  errors?: Partial<Record<keyof InlineAddressFormValues, string>>
}

export function LogisticsAddressFields({
  idPrefix,
  values,
  onChange,
  parishes,
  defaultContactNumber,
  defaultLabel,
  errors = {},
}: LogisticsAddressFieldsProps) {
  function set(field: keyof InlineAddressFormValues, value: string) {
    onChange({ ...values, [field]: value })
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          id={`${idPrefix}-label`}
          label="Label"
          value={values.label}
          placeholder={defaultLabel ?? 'Address label'}
          onChange={(e) => set('label', e.target.value)}
          className="text-base"
        />
        <Input
          id={`${idPrefix}-recipient`}
          label="Recipient name"
          value={values.recipient_name}
          placeholder="Who is at this location"
          onChange={(e) => set('recipient_name', e.target.value)}
          className="text-base"
        />
      </div>
      <Input
        id={`${idPrefix}-line1`}
        label="Street address"
        value={values.line1}
        placeholder="Street, building, or landmark"
        onChange={(e) => set('line1', e.target.value)}
        error={errors.line1}
        required
        className="text-base"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          id={`${idPrefix}-line2`}
          label="Apt / unit (optional)"
          value={values.line2}
          onChange={(e) => set('line2', e.target.value)}
          className="text-base"
        />
        <Input
          id={`${idPrefix}-community`}
          label="Community / town"
          value={values.community}
          onChange={(e) => set('community', e.target.value)}
          className="text-base"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`${idPrefix}-parish`} className="block text-xs font-medium uppercase tracking-wider text-muted">
            Parish
          </label>
          <select
            id={`${idPrefix}-parish`}
            value={values.parish}
            onChange={(e) => set('parish', e.target.value)}
            className={selectClass}
            required
            aria-invalid={Boolean(errors.parish)}
          >
            <option value="">Select parish</option>
            {parishes.map((parish) => (
              <option key={parish} value={parish}>
                {parish}
              </option>
            ))}
          </select>
          {errors.parish && <p className="text-sm text-red-400">{errors.parish}</p>}
        </div>
        <Input
          id={`${idPrefix}-contact`}
          label="Contact number"
          value={values.contact_number}
          placeholder={defaultContactNumber ?? '876…'}
          onChange={(e) => set('contact_number', e.target.value)}
          error={errors.contact_number}
          required
          className="text-base"
          inputMode="tel"
        />
      </div>
      <Input
        id={`${idPrefix}-notes`}
        label="Delivery notes (optional)"
        value={values.delivery_notes}
        placeholder="Gate code, landmarks, etc."
        onChange={(e) => set('delivery_notes', e.target.value)}
        className="text-base"
      />
    </div>
  )
}
