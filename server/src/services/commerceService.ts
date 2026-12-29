import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  appSettings,
  customerNotifications,
  deliveries,
  pointLedger,
  walletLedger,
  type UserRow,
} from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { utcIsoformat } from '../lib/dates.js'

const LOCAL_DELIVERY_SETTING_KEY = 'local_delivery_enabled'
const POINTS_PERCENT = 5

function money(value: unknown): number {
  return Math.round(parseFloat(String(value ?? 0)) * 100) / 100
}

function parseBool(value: string | null | undefined, fallback: boolean): boolean {
  if (value == null) return fallback
  const normalized = value.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  return fallback
}

export async function localDeliveryEnabled(): Promise<boolean> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, LOCAL_DELIVERY_SETTING_KEY)).limit(1)
  return parseBool(row?.value, true)
}

export async function getLocalDeliverySettings() {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, LOCAL_DELIVERY_SETTING_KEY)).limit(1)
  return {
    local_delivery_enabled: parseBool(row?.value, true),
    updated_at: utcIsoformat(row?.updatedAt ?? null),
  }
}

export async function setLocalDeliveryEnabled(enabled: boolean, updatedBy?: UserRow) {
  const value = enabled ? 'true' : 'false'
  const [existing] = await db.select().from(appSettings).where(eq(appSettings.key, LOCAL_DELIVERY_SETTING_KEY)).limit(1)
  if (existing) {
    await db
      .update(appSettings)
      .set({ value, updatedAt: new Date(), updatedById: updatedBy?.id ?? existing.updatedById })
      .where(eq(appSettings.key, LOCAL_DELIVERY_SETTING_KEY))
  } else {
    await db.insert(appSettings).values({
      key: LOCAL_DELIVERY_SETTING_KEY,
      value,
      updatedById: updatedBy?.id ?? null,
    })
  }
  return getLocalDeliverySettings()
}

export async function walletBalance(customerId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${walletLedger.amountJmd}), 0)` })
    .from(walletLedger)
    .where(eq(walletLedger.customerId, customerId))
  return money(row?.total)
}

export async function pointsBalance(customerId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${pointLedger.points}), 0)` })
    .from(pointLedger)
    .where(eq(pointLedger.customerId, customerId))
  return Number(row?.total ?? 0)
}

export async function recordNotification(customerId: string, title: string, body: string, kind: string) {
  await db.insert(customerNotifications).values({
    customerId,
    title: title.slice(0, 120),
    body: body.slice(0, 300),
    kind: kind.slice(0, 40),
  })
}

export async function listNotifications(customer: UserRow, limit = 30) {
  const rows = await db
    .select()
    .from(customerNotifications)
    .where(eq(customerNotifications.customerId, customer.id))
    .orderBy(desc(customerNotifications.createdAt))
    .limit(limit)
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    kind: row.kind,
    read: row.readAt != null,
    created_at: utcIsoformat(row.createdAt),
  }))
}

export async function markNotificationsRead(customer: UserRow) {
  await db
    .update(customerNotifications)
    .set({ readAt: new Date() })
    .where(and(eq(customerNotifications.customerId, customer.id), isNull(customerNotifications.readAt)))
}

function deliverySummary(row: typeof deliveries.$inferSelect) {
  return {
    id: row.id,
    reference: row.reference,
    pickup_label: row.pickupLabel,
    pickup_line: row.pickupLine,
    dropoff_label: row.dropoffLabel,
    dropoff_line: row.dropoffLine,
    size: row.recommendedVehicle,
    notes: row.pickupNotes || row.dropoffNotes || '',
    fee_jmd: (row.finalAmountCents ?? row.estimatedAmountCents) / 100,
    points_earned: Math.round(((row.finalAmountCents ?? row.estimatedAmountCents) / 100) * POINTS_PERCENT / 100),
    status: row.status,
    created_at: utcIsoformat(row.createdAt),
    picked_up_at: utcIsoformat(row.pickedUpAt),
    en_route_at: utcIsoformat(row.assignedAt),
    delivered_at: utcIsoformat(row.completedAt),
  }
}

export async function addWalletFunds(customer: UserRow, amount: number) {
  if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
    throw new AppError('Enter an amount between J$1 and J$100,000')
  }
  await db.insert(walletLedger).values({
    customerId: customer.id,
    amountJmd: amount.toFixed(2),
    kind: 'purchase',
    memo: 'Wallet purchase',
  })
  return commerceSummary(customer)
}

export async function commerceSummary(customer: UserRow) {
  const unreadRows = await db
    .select({ id: customerNotifications.id })
    .from(customerNotifications)
    .where(and(eq(customerNotifications.customerId, customer.id), isNull(customerNotifications.readAt)))
  const recent = await db
    .select()
    .from(deliveries)
    .where(eq(deliveries.customerId, customer.id))
    .orderBy(desc(deliveries.createdAt))
    .limit(8)
  const mapped = recent.map(deliverySummary)
  const active = mapped.find((item) => !['completed', 'cancelled'].includes(item.status)) ?? null
  const ledger = await db
    .select()
    .from(walletLedger)
    .where(eq(walletLedger.customerId, customer.id))
    .orderBy(desc(walletLedger.createdAt))
    .limit(10)
  return {
    local_delivery_enabled: await localDeliveryEnabled(),
    wallet_balance_jmd: await walletBalance(customer.id),
    points_balance: await pointsBalance(customer.id),
    points_percent: POINTS_PERCENT,
    unread_notifications: unreadRows.length,
    notifications: await listNotifications(customer, 6),
    sizes: [],
    active_delivery: active,
    recent_deliveries: mapped,
    wallet_activity: ledger.map((row) => ({
      id: row.id,
      amount_jmd: money(row.amountJmd),
      kind: row.kind,
      memo: row.memo,
      created_at: utcIsoformat(row.createdAt),
    })),
  }
}

export async function awardDeliveryPoints(customerId: string, deliveryId: string, feeCents: number, reference: string) {
  const points = Math.round((feeCents / 100) * POINTS_PERCENT / 100)
  if (points <= 0) return
  await db.insert(pointLedger).values({
    customerId,
    points,
    kind: 'earn',
    memo: `${POINTS_PERCENT}% of ${reference}`,
    localDeliveryId: deliveryId,
  })
}
