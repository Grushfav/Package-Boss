import { eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { deliveryFeeRules, type UserRow } from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { utcIsoformat } from '../lib/dates.js'

export const VEHICLE_TIERS = ['bike', 'car', 'van_truck'] as const
export type VehicleTier = (typeof VEHICLE_TIERS)[number]

const DEFAULTS: Record<
  VehicleTier,
  {
    baseFeeCents: number
    perKmCents: number
    bulkySurchargeCents: number
    immediateMultiplierBps: number
    sameDayMultiplierBps: number
    scheduledMultiplierBps: number
    authBufferCents: number
    platformFeeBps: number
  }
> = {
  bike: {
    baseFeeCents: 50000,
    perKmCents: 4000,
    bulkySurchargeCents: 20000,
    immediateMultiplierBps: 12000,
    sameDayMultiplierBps: 10000,
    scheduledMultiplierBps: 9000,
    authBufferCents: 15000,
    platformFeeBps: 1500,
  },
  car: {
    baseFeeCents: 80000,
    perKmCents: 5000,
    bulkySurchargeCents: 30000,
    immediateMultiplierBps: 12000,
    sameDayMultiplierBps: 10000,
    scheduledMultiplierBps: 9000,
    authBufferCents: 20000,
    platformFeeBps: 1500,
  },
  van_truck: {
    baseFeeCents: 120000,
    perKmCents: 7000,
    bulkySurchargeCents: 40000,
    immediateMultiplierBps: 11500,
    sameDayMultiplierBps: 10000,
    scheduledMultiplierBps: 9000,
    authBufferCents: 30000,
    platformFeeBps: 1500,
  },
}

export function recommendVehicle(opts: {
  weightLbs?: number | null
  isBulky?: boolean
  itemType?: string
}): VehicleTier {
  const weight = opts.weightLbs ?? null
  if (weight != null) {
    if (weight > 100) return 'van_truck'
    if (weight > 20) return opts.isBulky ? 'van_truck' : 'car'
    return opts.isBulky ? 'car' : 'bike'
  }
  if (opts.isBulky || opts.itemType === 'hardware') return 'van_truck'
  if (opts.itemType === 'electronics' || opts.itemType === 'food') return 'car'
  return 'bike'
}

function ruleToDict(row: typeof deliveryFeeRules.$inferSelect) {
  return {
    id: row.id,
    vehicle_tier: row.vehicleTier,
    base_fee_cents: row.baseFeeCents,
    per_km_cents: row.perKmCents,
    bulky_surcharge_cents: row.bulkySurchargeCents,
    immediate_multiplier_bps: row.immediateMultiplierBps,
    same_day_multiplier_bps: row.sameDayMultiplierBps,
    scheduled_multiplier_bps: row.scheduledMultiplierBps,
    auth_buffer_cents: row.authBufferCents,
    platform_fee_bps: row.platformFeeBps,
    updated_at: utcIsoformat(row.updatedAt),
  }
}

export async function seedFeeRules() {
  for (const tier of VEHICLE_TIERS) {
    const [existing] = await db.select().from(deliveryFeeRules).where(eq(deliveryFeeRules.vehicleTier, tier)).limit(1)
    if (existing) continue
    const defaults = DEFAULTS[tier]
    await db.insert(deliveryFeeRules).values({
      vehicleTier: tier,
      ...defaults,
    })
  }
}

export async function listFeeRules() {
  await seedFeeRules()
  const rows = await db.select().from(deliveryFeeRules)
  const order = new Map(VEHICLE_TIERS.map((tier, index) => [tier, index]))
  return rows
    .slice()
    .sort((a, b) => (order.get(a.vehicleTier as VehicleTier) ?? 99) - (order.get(b.vehicleTier as VehicleTier) ?? 99))
    .map(ruleToDict)
}

export async function updateFeeRule(tier: string, data: Record<string, unknown>, admin: UserRow) {
  if (!VEHICLE_TIERS.includes(tier as VehicleTier)) throw new AppError('Choose bike, car, or van/truck.')
  await seedFeeRules()
  const patch: Partial<typeof deliveryFeeRules.$inferInsert> = {
    updatedAt: new Date(),
    updatedById: admin.id,
  }
  const fields: Array<[keyof typeof patch, string]> = [
    ['baseFeeCents', 'base_fee_cents'],
    ['perKmCents', 'per_km_cents'],
    ['bulkySurchargeCents', 'bulky_surcharge_cents'],
    ['immediateMultiplierBps', 'immediate_multiplier_bps'],
    ['sameDayMultiplierBps', 'same_day_multiplier_bps'],
    ['scheduledMultiplierBps', 'scheduled_multiplier_bps'],
    ['authBufferCents', 'auth_buffer_cents'],
    ['platformFeeBps', 'platform_fee_bps'],
  ]
  for (const [column, key] of fields) {
    if (data[key] == null) continue
    const value = Number(data[key])
    if (!Number.isInteger(value) || value < 0) throw new AppError('Fee values must be whole numbers.')
    ;(patch as Record<string, unknown>)[column] = value
  }
  const [updated] = await db
    .update(deliveryFeeRules)
    .set(patch)
    .where(eq(deliveryFeeRules.vehicleTier, tier))
    .returning()
  return ruleToDict(updated!)
}

export async function quoteDeliveryFee(opts: {
  vehicle: string
  distanceMeters: number
  speed: string
  isBulky: boolean
  photoFlagged: boolean
}) {
  await seedFeeRules()
  const tier = VEHICLE_TIERS.includes(opts.vehicle as VehicleTier) ? (opts.vehicle as VehicleTier) : 'car'
  const [rule] = await db.select().from(deliveryFeeRules).where(eq(deliveryFeeRules.vehicleTier, tier)).limit(1)
  if (!rule) throw new AppError('Delivery fees are not configured.')
  const km = Math.max(opts.distanceMeters, 0) / 1000
  let cents = rule.baseFeeCents + Math.round(km * rule.perKmCents)
  if (opts.isBulky) cents += rule.bulkySurchargeCents
  const multiplier =
    opts.speed === 'immediate'
      ? rule.immediateMultiplierBps
      : opts.speed === 'scheduled'
        ? rule.scheduledMultiplierBps
        : rule.sameDayMultiplierBps
  cents = Math.round((cents * multiplier) / 10000)
  const buffer = opts.isBulky || opts.photoFlagged ? rule.authBufferCents : 0
  return {
    vehicle_tier: tier,
    estimated_amount_cents: cents,
    authorized_amount_cents: cents + buffer,
    buffer_cents: buffer,
    platform_fee_bps: rule.platformFeeBps,
    fee_jmd: cents / 100,
    authorized_jmd: (cents + buffer) / 100,
  }
}
