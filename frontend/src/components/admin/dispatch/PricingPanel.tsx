import { useMemo, useState } from 'react'
import { updateAdminFee, type FeeRule } from '../../../api/deliveries'
import { getErrorMessage } from '../../../api/client'
import {
  bpsToMultiplierInput,
  bpsToPercentInput,
  centsToJmdInput,
  formatJmdFromCents,
  jmdInputToCents,
  multiplierInputToBps,
  percentInputToBps,
  quoteFromRule,
  vehicleLabel,
} from '../../../lib/deliveryUi'

interface Draft {
  base: string
  perKm: string
  bulky: string
  immediate: string
  sameDay: string
  scheduled: string
  buffer: string
  platform: string
}

function toDraft(rule: FeeRule): Draft {
  return {
    base: centsToJmdInput(rule.base_fee_cents),
    perKm: centsToJmdInput(rule.per_km_cents),
    bulky: centsToJmdInput(rule.bulky_surcharge_cents),
    immediate: bpsToMultiplierInput(rule.immediate_multiplier_bps),
    sameDay: bpsToMultiplierInput(rule.same_day_multiplier_bps),
    scheduled: bpsToMultiplierInput(rule.scheduled_multiplier_bps),
    buffer: centsToJmdInput(rule.auth_buffer_cents),
    platform: bpsToPercentInput(rule.platform_fee_bps),
  }
}

function formatPercent(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}

function immediateMultiplierHint(value: string) {
  const bps = multiplierInputToBps(value)
  if (bps == null || bps <= 0) return 'Enter a multiplier above zero.'
  const shown = (bps / 10000).toFixed(2)
  if (bps === 10000) return `${shown}× means the same as the same-day fare.`
  const percent = formatPercent(Math.abs(bps - 10000) / 100)
  if (bps > 10000) return `${shown}× means ${percent}% above the same-day fare.`
  return `${shown}× means ${percent}% below the same-day fare.`
}

function draftToRule(draft: Draft): FeeRule | null {
  const base = jmdInputToCents(draft.base)
  const perKm = jmdInputToCents(draft.perKm)
  const bulky = jmdInputToCents(draft.bulky)
  const buffer = jmdInputToCents(draft.buffer)
  const immediate = multiplierInputToBps(draft.immediate)
  const sameDay = multiplierInputToBps(draft.sameDay)
  const scheduled = multiplierInputToBps(draft.scheduled)
  const platform = percentInputToBps(draft.platform)
  if ([base, perKm, bulky, buffer, immediate, sameDay, scheduled, platform].some((value) => value == null || value < 0)) {
    return null
  }
  if ((immediate ?? 0) <= 0 || (sameDay ?? 0) <= 0 || (scheduled ?? 0) <= 0) return null
  return {
    id: '',
    vehicle_tier: '',
    base_fee_cents: base!,
    per_km_cents: perKm!,
    bulky_surcharge_cents: bulky!,
    immediate_multiplier_bps: immediate!,
    same_day_multiplier_bps: sameDay!,
    scheduled_multiplier_bps: scheduled!,
    auth_buffer_cents: buffer!,
    platform_fee_bps: platform!,
  }
}

const FIELDS: Array<{ key: keyof Draft; label: string; hint: string; prefix?: string; suffix?: string }> = [
  { key: 'base', label: 'Base fare', hint: 'Starting price before distance.', prefix: 'J$' },
  { key: 'perKm', label: 'Per kilometre', hint: 'Added for each kilometre of the route.', prefix: 'J$' },
  { key: 'bulky', label: 'Bulky surcharge', hint: 'Added when the customer marks the item bulky.', prefix: 'J$' },
  { key: 'immediate', label: 'Immediate multiplier', hint: '', suffix: '×' },
  { key: 'sameDay', label: 'Same-day multiplier', hint: 'Usually 1.00×, the standard fare.', suffix: '×' },
  { key: 'scheduled', label: 'Scheduled multiplier', hint: 'Use below 1.00× to discount booked-ahead trips.', suffix: '×' },
  { key: 'buffer', label: 'Card hold buffer', hint: 'Extra hold for bulky or photo-flagged jobs.', prefix: 'J$' },
  { key: 'platform', label: 'Platform fee', hint: 'Share kept from the courier payout.', suffix: '%' },
]

export function PricingPanel({ fees, onSaved }: { fees: FeeRule[]; onSaved: () => Promise<void> }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(fees.map((rule) => [rule.vehicle_tier, toDraft(rule)])),
  )
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [previewTier, setPreviewTier] = useState(fees.find((rule) => rule.vehicle_tier === 'car')?.vehicle_tier ?? 'car')

  const dirty = fees.some((rule) => JSON.stringify(drafts[rule.vehicle_tier]) !== JSON.stringify(toDraft(rule)))
  const invalid = fees.some((rule) => !draftToRule(drafts[rule.vehicle_tier] ?? toDraft(rule)))

  const preview = useMemo(() => {
    const draft = drafts[previewTier]
    const rule = draft ? draftToRule(draft) : null
    if (!rule) return null
    return quoteFromRule(rule, { km: 5, speed: 'immediate', bulky: true })
  }, [drafts, previewTier])

  async function saveAll() {
    setSaving(true)
    setError('')
    setMessage('')
    try {
      for (const rule of fees) {
        const next = draftToRule(drafts[rule.vehicle_tier])
        if (!next) throw new Error('Check the highlighted rates before saving.')
        const original = toDraft(rule)
        if (JSON.stringify(original) === JSON.stringify(drafts[rule.vehicle_tier])) continue
        await updateAdminFee(rule.vehicle_tier, {
          base_fee_cents: next.base_fee_cents,
          per_km_cents: next.per_km_cents,
          bulky_surcharge_cents: next.bulky_surcharge_cents,
          immediate_multiplier_bps: next.immediate_multiplier_bps,
          same_day_multiplier_bps: next.same_day_multiplier_bps,
          scheduled_multiplier_bps: next.scheduled_multiplier_bps,
          auth_buffer_cents: next.auth_buffer_cents,
          platform_fee_bps: next.platform_fee_bps,
        })
      }
      await onSaved()
      setMessage('Pricing saved. New quotes will use these rates.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black">Pricing</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Rates are shown in Jamaican dollars and multipliers, so dispatch can read them at a glance.
          </p>
        </div>
        <button
          type="button"
          disabled={!dirty || invalid || saving}
          onClick={() => void saveAll()}
          className="min-h-11 rounded-xl bg-boss-gold px-4 text-sm font-bold text-black disabled:bg-card disabled:text-muted disabled:opacity-100"
        >
          {saving ? 'Saving…' : dirty ? 'Save all pricing' : 'Saved'}
        </button>
      </div>
      {dirty && <p className="text-sm text-boss-gold">You have unsaved pricing changes.</p>}
      {message && <p className="rounded-xl bg-boss-green/10 px-3 py-2 text-sm text-boss-green">{message}</p>}
      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      <div className="grid gap-4 xl:grid-cols-3">
        {fees.map((rule) => {
          const draft = drafts[rule.vehicle_tier] ?? toDraft(rule)
          const valid = Boolean(draftToRule(draft))
          return (
            <section key={rule.id} className="rounded-2xl border border-border bg-card p-4">
              <h3 className="font-black">{vehicleLabel(rule.vehicle_tier)}</h3>
              {!valid && <p className="mt-1 text-xs text-red-300">Enter amounts of zero or more, and multipliers above zero.</p>}
              <div className="mt-3 space-y-3">
                {FIELDS.map((field) => (
                  <label key={field.key} className="block text-sm">
                    <span className="font-semibold">{field.label}</span>
                    <span className="mt-1 flex items-center gap-2">
                      {field.prefix && <span className="text-muted">{field.prefix}</span>}
                      <input
                        inputMode="decimal"
                        value={draft[field.key]}
                        onChange={(event) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [rule.vehicle_tier]: { ...draft, [field.key]: event.target.value },
                          }))
                        }
                        className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
                      />
                      {field.suffix && <span className="text-muted">{field.suffix}</span>}
                    </span>
                    <span className="mt-1 block text-xs text-muted">
                      {field.key === 'immediate' ? immediateMultiplierHint(draft.immediate) : field.hint}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          )
        })}
      </div>

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-black">Example quote</h3>
            <p className="text-sm text-muted">5 km, immediate, bulky.</p>
          </div>
          <label className="text-sm">
            Vehicle
            <select
              value={previewTier}
              onChange={(event) => setPreviewTier(event.target.value)}
              className="ml-2 min-h-11 rounded-xl border border-border bg-background px-3 text-base"
            >
              {fees.map((rule) => (
                <option key={rule.vehicle_tier} value={rule.vehicle_tier}>
                  {vehicleLabel(rule.vehicle_tier)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {preview ? (
          <p className="mt-3 text-2xl font-black">
            5 km immediate bulky by {vehicleLabel(previewTier)} = {formatJmdFromCents(preview.estimated_cents)}
            <span className="mt-1 block text-sm font-medium text-muted">
              Card hold {formatJmdFromCents(preview.authorized_cents)} including the bulky buffer.
            </span>
          </p>
        ) : (
          <p className="mt-3 text-sm text-red-300">Fix the rates to preview a quote.</p>
        )}
      </section>
    </div>
  )
}
