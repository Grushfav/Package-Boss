import { and, desc, eq, inArray, isNotNull, like, lte, or, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  bearers,
  courierOrgs,
  deliveries,
  deliveryEvents,
  deliveryStops,
  packages,
  users,
  type UserRow,
} from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { utcIsoformat } from '../lib/dates.js'
import { generatePodCode, hashToken, maskName, maskPhone } from '../lib/deliveryCrypto.js'
import { encryptSecret, decryptSecret } from './dimeCrypto.js'
import { quoteRoute, assertCoord, haversineMeters } from './geoService.js'
import { quoteDeliveryFee, recommendVehicle } from './localFeeService.js'
import { localDeliveryEnabled, recordNotification, awardDeliveryPoints } from './commerceService.js'
import { authorizeDeliveryHold, captureAfterAdjustment, settleCourierPayout, voidDeliveryPayment } from './deliveryPaymentService.js'
import { publicObjectUrl } from './r2UploadService.js'
import { bearerToDict, getBearerForUser, requireBearerRow } from './bearerService.js'
import { publishRoom, deliveryRoom, dispatchRoom, requestEdgeCapture } from './realtimeHub.js'
import { config } from '../config.js'

export const OPEN_DELIVERY_STATUSES = [
  'pending_dispatch',
  'assigned',
  'en_route_pickup',
  'picked_up',
  'in_progress',
  'en_route_dropoff',
  'delivered_pending_capture',
] as const

const NEXT_STATUS: Record<string, string> = {
  assigned: 'en_route_pickup',
  en_route_pickup: 'picked_up',
  picked_up: 'in_progress',
  in_progress: 'en_route_dropoff',
}

async function nextReference() {
  const [row] = await db.select({ value: sql<number>`count(*)` }).from(deliveries)
  return `DL-${String(Number(row?.value ?? 0) + 1).padStart(4, '0')}`
}

async function addEvent(
  deliveryId: string,
  actor: UserRow | null,
  eventType: string,
  fromStatus: string | null,
  toStatus: string | null,
  note?: string,
) {
  await db.insert(deliveryEvents).values({
    deliveryId,
    actorId: actor?.id ?? null,
    actorRole: actor?.role ?? null,
    eventType,
    fromStatus,
    toStatus,
    note: note ?? null,
  })
}

function centsToJmd(cents: number | null | undefined) {
  return (cents ?? 0) / 100
}

export async function serializeDelivery(
  row: typeof deliveries.$inferSelect,
  viewer: UserRow,
  opts: { includePod?: boolean } = {},
) {
  let driver = null
  if (row.assignedBearerId) {
    const [bearer] = await db.select().from(bearers).where(eq(bearers.id, row.assignedBearerId)).limit(1)
    const [org] = bearer
      ? await db.select().from(courierOrgs).where(eq(courierOrgs.id, bearer.orgId)).limit(1)
      : [null]
    if (bearer) {
      driver = {
        first_name: bearer.displayName.split(' ')[0],
        photo_url: publicObjectUrl(bearer.photoObjectKey),
        org_name: org?.businessName ?? null,
        vehicle_type: bearer.vehicleType,
        vehicle_make: bearer.vehicleMake,
        vehicle_color: bearer.vehicleColor,
        plate_number: bearer.plateNumber,
        rating_avg: Number(bearer.ratingAvg),
        completed_count: bearer.completedCount,
        phone_masked: maskPhone(bearer.phone),
      }
    }
  }

  const includeFullAddress = viewer.role !== 'customer' || viewer.id === row.customerId || viewer.id === row.recipientUserId
  const payload: Record<string, unknown> = {
    id: row.id,
    reference: row.reference,
    source_type: row.sourceType,
    freight_package_id: row.freightPackageId,
    package_count: row.packageCount,
    item_type: row.itemType,
    item_description: row.itemDescription,
    is_bulky: row.isBulky,
    recommended_vehicle: row.recommendedVehicle,
    package_photo_url: publicObjectUrl(row.packagePhotoR2Key),
    needs_photo_review: row.needsPhotoReview,
    delivery_speed: row.deliverySpeed,
    scheduled_for: utcIsoformat(row.scheduledFor),
    pickup_notes: row.pickupNotes,
    dropoff_notes: row.dropoffNotes,
    pickup_label: row.pickupLabel,
    pickup_line: includeFullAddress ? row.pickupLine : row.pickupParish,
    pickup_parish: row.pickupParish,
    pickup_lat: Number(row.pickupLat),
    pickup_lng: Number(row.pickupLng),
    dropoff_label: row.dropoffLabel,
    dropoff_line: includeFullAddress ? row.dropoffLine : row.dropoffParish,
    dropoff_parish: row.dropoffParish,
    dropoff_lat: Number(row.dropoffLat),
    dropoff_lng: Number(row.dropoffLng),
    distance_meters: row.distanceMeters,
    duration_seconds: row.durationSeconds,
    estimated_delivery_start: utcIsoformat(row.estimatedDeliveryStart),
    estimated_delivery_end: utcIsoformat(row.estimatedDeliveryEnd),
    estimated_amount_cents: row.estimatedAmountCents,
    authorized_amount_cents: row.authorizedAmountCents,
    final_amount_cents: row.finalAmountCents,
    fee_jmd: centsToJmd(row.finalAmountCents ?? row.estimatedAmountCents),
    dispatch_scope: row.dispatchScope,
    status: row.status,
    assigned_org_id: row.assignedOrgId,
    assigned_bearer_id: row.assignedBearerId,
    last_bearer_lat: row.lastBearerLat ? Number(row.lastBearerLat) : null,
    last_bearer_lng: row.lastBearerLng ? Number(row.lastBearerLng) : null,
    last_gps_at: utcIsoformat(row.lastGpsAt),
    driver,
    created_at: utcIsoformat(row.createdAt),
    assigned_at: utcIsoformat(row.assignedAt),
    picked_up_at: utcIsoformat(row.pickedUpAt),
    completed_at: utcIsoformat(row.completedAt),
    admin_adjustment_reason: viewer.role === 'admin' ? row.adminAdjustmentReason : null,
  }
  if (opts.includePod && viewer.id === row.customerId && row.podCodeEncrypted) {
    payload.pod_code = decryptSecret(row.podCodeEncrypted)
  }
  return payload
}

export async function lookupBossRecipient(bossId: string) {
  const shippingId = bossId.trim().toUpperCase()
  const [user] = await db.select().from(users).where(eq(users.shippingId, shippingId)).limit(1)
  if (!user || user.role !== 'customer') throw new AppError('Boss ID not found.', 404)
  const { deliveryAddresses } = await import('../db/schema/index.js')
  const addresses = await db.select().from(deliveryAddresses).where(eq(deliveryAddresses.customerId, user.id))
  const preferred = addresses.find((item) => item.isDefault) ?? addresses[0]
  return {
    user_id: user.id,
    display_name: maskName(user.firstName, user.lastName),
    parish: preferred?.parish ?? user.parish,
    zone: preferred?.community ?? preferred?.parish ?? user.parish,
    map_preview: preferred
      ? {
          label: preferred.label,
          parish: preferred.parish,
          community: preferred.community,
        }
      : { parish: user.parish },
  }
}

export async function quoteCustomerDelivery(data: Record<string, unknown>) {
  const pickup = assertCoord(data.pickup_lat, data.pickup_lng)
  const dropoff = assertCoord(data.dropoff_lat, data.dropoff_lng)
  const isBulky = Boolean(data.is_bulky)
  const vehicle =
    String(data.recommended_vehicle ?? '') ||
    recommendVehicle({
      weightLbs: data.weight_lbs != null ? Number(data.weight_lbs) : null,
      isBulky,
      itemType: String(data.item_type ?? 'other'),
    })
  const route = await quoteRoute(pickup, dropoff, vehicle)
  const fee = await quoteDeliveryFee({
    vehicle,
    distanceMeters: route.distance_meters,
    speed: String(data.delivery_speed ?? 'immediate'),
    isBulky,
    photoFlagged: Boolean(data.package_photo_r2_key),
  })
  return { ...fee, ...route, recommended_vehicle: vehicle }
}

export async function createCustomerDelivery(customer: UserRow, data: Record<string, unknown>, ipAddress?: string) {
  if (customer.role !== 'customer') throw new AppError('Customer account required.', 403)
  if (!(await localDeliveryEnabled())) throw new AppError('Local delivery is turned off right now.')
  const quote = await quoteCustomerDelivery(data)
  const pickup = assertCoord(data.pickup_lat, data.pickup_lng)
  const dropoff = assertCoord(data.dropoff_lat, data.dropoff_lng)
  const pod = generatePodCode()
  const now = new Date()
  const durationMs = (quote.duration_seconds || 1800) * 1000
  const [job] = await db
    .insert(deliveries)
    .values({
      reference: await nextReference(),
      customerId: customer.id,
      sourceType: String(data.source_type ?? 'standalone'),
      freightPackageId: data.freight_package_id ? String(data.freight_package_id) : null,
      freightPackageIds: Array.isArray(data.freight_package_ids) ? data.freight_package_ids.map(String) : null,
      packageCount: Math.max(1, Number(data.package_count ?? 1) || 1),
      itemType: String(data.item_type ?? 'other'),
      itemDescription: data.item_description ? String(data.item_description).slice(0, 500) : null,
      isBulky: Boolean(data.is_bulky),
      recommendedVehicle: quote.recommended_vehicle,
      packagePhotoR2Key: data.package_photo_r2_key ? String(data.package_photo_r2_key) : null,
      needsPhotoReview: Boolean(data.package_photo_r2_key) || Boolean(data.is_bulky),
      deliverySpeed: String(data.delivery_speed ?? 'immediate'),
      scheduledFor: data.scheduled_for ? new Date(String(data.scheduled_for)) : null,
      pickupNotes: data.pickup_notes ? String(data.pickup_notes).slice(0, 500) : null,
      dropoffNotes: data.dropoff_notes ? String(data.dropoff_notes).slice(0, 500) : null,
      recipientUserId: data.recipient_user_id ? String(data.recipient_user_id) : null,
      pickupLabel: String(data.pickup_label ?? 'Pickup').slice(0, 80),
      pickupLine: String(data.pickup_line ?? '').slice(0, 255),
      pickupParish: data.pickup_parish ? String(data.pickup_parish) : null,
      pickupLat: String(pickup.lat),
      pickupLng: String(pickup.lng),
      dropoffLabel: String(data.dropoff_label ?? 'Drop-off').slice(0, 80),
      dropoffLine: String(data.dropoff_line ?? '').slice(0, 255),
      dropoffParish: data.dropoff_parish ? String(data.dropoff_parish) : null,
      dropoffLat: String(dropoff.lat),
      dropoffLng: String(dropoff.lng),
      distanceMeters: quote.distance_meters,
      durationSeconds: quote.duration_seconds,
      podCodeHash: hashToken(pod),
      podCodeEncrypted: encryptSecret(pod),
      estimatedDeliveryStart: now,
      estimatedDeliveryEnd: new Date(now.getTime() + durationMs + 20 * 60 * 1000),
      estimatedAmountCents: quote.estimated_amount_cents,
      authorizedAmountCents: quote.authorized_amount_cents,
      dispatchScope: String(data.dispatch_scope ?? (data.source_type === 'freight_handoff' ? 'internal_priority' : 'open_pool')),
      externalReleaseAt:
        data.source_type === 'freight_handoff' ? new Date(Date.now() + 20 * 60 * 1000) : null,
      status: 'pending_payment',
    })
    .returning()

  await db.insert(deliveryStops).values([
    {
      deliveryId: job!.id,
      kind: 'pickup',
      lat: String(pickup.lat),
      lng: String(pickup.lng),
      parish: data.pickup_parish ? String(data.pickup_parish) : null,
      label: String(data.pickup_label ?? 'Pickup').slice(0, 80),
      notes: data.pickup_notes ? String(data.pickup_notes).slice(0, 500) : null,
      addressId: data.pickup_address_id ? String(data.pickup_address_id) : null,
      sortOrder: 0,
    },
    {
      deliveryId: job!.id,
      kind: 'dropoff',
      lat: String(dropoff.lat),
      lng: String(dropoff.lng),
      parish: data.dropoff_parish ? String(data.dropoff_parish) : null,
      label: String(data.dropoff_label ?? 'Drop-off').slice(0, 80),
      notes: data.dropoff_notes ? String(data.dropoff_notes).slice(0, 500) : null,
      addressId: data.dropoff_address_id ? String(data.dropoff_address_id) : null,
      sortOrder: 1,
    },
  ])

  try {
    await authorizeDeliveryHold({
      customer,
      deliveryId: job!.id,
      amountCents: quote.authorized_amount_cents,
      savedCardId: data.saved_card_id ? String(data.saved_card_id) : undefined,
      ipAddress,
    })
  } catch (err) {
    await db.update(deliveries).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(deliveries.id, job!.id))
    throw err
  }

  await db
    .update(deliveries)
    .set({ status: 'pending_dispatch', updatedAt: new Date() })
    .where(eq(deliveries.id, job!.id))
  await addEvent(job!.id, customer, 'created', 'pending_payment', 'pending_dispatch')
  await recordNotification(
    customer.id,
    'Delivery booked',
    `${job!.reference} is waiting for a driver.`,
    'local_delivery',
  )
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job!.id)).limit(1)
  publishRoom(dispatchRoom(), { type: 'job_created', delivery_id: job!.id })
  return serializeDelivery(updated!, customer, { includePod: true })
}

export async function createFreightHandoff(customer: UserRow, data: Record<string, unknown>, ipAddress?: string) {
  const packageIds = Array.isArray(data.package_ids) ? data.package_ids.map(String) : []
  if (!packageIds.length) throw new AppError('Select at least one package.')
  const rows = await db
    .select()
    .from(packages)
    .where(and(eq(packages.customerId, customer.id), inArray(packages.id, packageIds)))
  if (rows.length !== packageIds.length) throw new AppError('One or more packages were not found.')
  for (const pkg of rows) {
    if (pkg.status !== 'ready_for_pickup') throw new AppError('Packages must be ready for pickup.')
    if (pkg.billingStatus !== 'paid') throw new AppError('Pay package charges before requesting delivery.')
  }
  const weight = rows.reduce((sum, pkg) => sum + Number(pkg.billableWeightLbs ?? pkg.actualWeightLbs ?? 0), 0)
  const created = await createCustomerDelivery(
    customer,
    {
      ...data,
      source_type: 'freight_handoff',
      freight_package_id: rows[0]!.id,
      freight_package_ids: packageIds,
      package_count: rows.length,
      item_type: 'freight',
      item_description: rows.map((pkg) => pkg.trackingNumber).join(', '),
      recommended_vehicle: recommendVehicle({ weightLbs: weight, isBulky: weight > 50 }),
      pickup_label: 'Package Boss Jamaica',
      pickup_line: config.jamaicaWarehouseLabel,
      pickup_parish: config.jamaicaWarehouseParish,
      pickup_lat: Number(config.jamaicaWarehouseLat),
      pickup_lng: Number(config.jamaicaWarehouseLng),
      dispatch_scope: 'internal_priority',
      weight_lbs: weight,
    },
    ipAddress,
  )
  for (const pkg of rows) {
    await db.update(packages).set({ status: 'delivery_requested', updatedAt: new Date() }).where(eq(packages.id, pkg.id))
  }
  return created
}

export async function getDeliveryForViewer(id: string, viewer: UserRow) {
  const [row] = await db.select().from(deliveries).where(eq(deliveries.id, id)).limit(1)
  if (!row) throw new AppError('Delivery not found.', 404)
  if (viewer.role === 'customer' && viewer.id !== row.customerId && viewer.id !== row.recipientUserId) {
    throw new AppError('Delivery not found.', 404)
  }
  if (viewer.role === 'bearer') {
    const bearer = await requireBearerRow(viewer)
    if (row.assignedBearerId && row.assignedBearerId !== bearer.id && row.status !== 'pending_dispatch') {
      throw new AppError('Delivery not found.', 404)
    }
  }
  return serializeDelivery(row, viewer, { includePod: viewer.id === row.customerId })
}

export async function listCustomerDeliveries(customer: UserRow) {
  const rows = await db
    .select()
    .from(deliveries)
    .where(or(eq(deliveries.customerId, customer.id), eq(deliveries.recipientUserId, customer.id)))
    .orderBy(desc(deliveries.createdAt))
    .limit(50)
  const result = []
  for (const row of rows) result.push(await serializeDelivery(row, customer, { includePod: row.customerId === customer.id }))
  return result
}

export function orgCanSeePendingJob(
  job: { dispatchScope: string; externalReleaseAt: Date | null },
  orgType?: string | null,
) {
  if (job.dispatchScope === 'internal_only' && orgType !== 'internal') return false
  if (
    job.dispatchScope === 'internal_priority' &&
    orgType !== 'internal' &&
    job.externalReleaseAt &&
    job.externalReleaseAt.getTime() > Date.now()
  ) {
    return false
  }
  return true
}

export async function listDispatchDeliveries(filters: Record<string, string | undefined> = {}) {
  const rows = await db.select().from(deliveries).orderBy(desc(deliveries.createdAt)).limit(200)
  return rows.filter((row) => {
    if (filters.status && row.status !== filters.status) return false
    if (filters.vehicle && row.recommendedVehicle !== filters.vehicle) return false
    if (filters.speed && row.deliverySpeed !== filters.speed) return false
    if (filters.parish && row.pickupParish !== filters.parish && row.dropoffParish !== filters.parish) return false
    if (filters.q) {
      const q = filters.q.toLowerCase()
      const hay = `${row.reference} ${row.pickupLine} ${row.dropoffLine}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    if (filters.review === '1' && !row.needsPhotoReview) return false
    return true
  })
}

export async function assignDelivery(opts: {
  deliveryId: string
  bearerId: string
  actor: UserRow
}) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, opts.deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  if (!['pending_dispatch', 'assigned'].includes(job.status)) throw new AppError('This job cannot be assigned.')
  const [bearer] = await db.select().from(bearers).where(eq(bearers.id, opts.bearerId)).limit(1)
  if (!bearer || bearer.status !== 'active') throw new AppError('Choose an active bearer.')
  if (opts.actor.role === 'courier_owner') {
    const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.ownerUserId, opts.actor.id)).limit(1)
    if (!org || bearer.orgId !== org.id) throw new AppError('You can only assign your own bearers.')
    if (job.status === 'pending_dispatch' && !orgCanSeePendingJob(job, org.orgType)) {
      throw new AppError('This job is reserved for the Package Boss fleet.')
    }
  }
  await db
    .update(deliveries)
    .set({
      assignedBearerId: bearer.id,
      assignedOrgId: bearer.orgId,
      assignedAt: new Date(),
      status: 'assigned',
      updatedAt: new Date(),
    })
    .where(eq(deliveries.id, job.id))
  await addEvent(job.id, opts.actor, 'assigned', job.status, 'assigned')
  await recordNotification(job.customerId, 'Driver assigned', `${job.reference} has a driver.`, 'local_delivery')
  publishRoom(deliveryRoom(job.id), { type: 'assigned', delivery_id: job.id })
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return serializeDelivery(updated!, opts.actor)
}

export async function claimDelivery(user: UserRow, deliveryId: string) {
  const bearer = await requireBearerRow(user)
  if (!bearer.online) throw new AppError('Go online before claiming jobs.')
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job || job.status !== 'pending_dispatch') throw new AppError('This job is no longer available.')
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, bearer.orgId)).limit(1)
  if (!orgCanSeePendingJob(job, org?.orgType)) {
    throw new AppError(
      job.dispatchScope === 'internal_priority'
        ? 'This job is in the internal first-look window.'
        : 'This job is reserved for the Package Boss fleet.',
    )
  }
  if (bearer.vehicleType !== job.recommendedVehicle && job.recommendedVehicle !== 'bike') {
    if (!(bearer.vehicleType === 'van_truck' || (bearer.vehicleType === 'car' && job.recommendedVehicle === 'bike'))) {
      throw new AppError('Your vehicle does not match this job.')
    }
  }
  return assignDelivery({ deliveryId, bearerId: bearer.id, actor: user })
}

export async function listOpenJobsForBearer(user: UserRow) {
  const bearer = await getBearerForUser(user)
  if (!bearer || bearer.status !== 'active') return []
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, bearer.orgId)).limit(1)
  const rows = await db.select().from(deliveries).where(eq(deliveries.status, 'pending_dispatch')).orderBy(desc(deliveries.createdAt))
  const visible = rows.filter((job) => {
    if (!orgCanSeePendingJob(job, org?.orgType)) return false
    if (org?.parishes?.length && job.pickupParish && !org.parishes.includes(job.pickupParish)) return false
    return true
  })
  const result = []
  for (const row of visible) result.push(await serializeDelivery(row, user))
  return result
}

export async function listBearerJobs(user: UserRow) {
  const bearer = await getBearerForUser(user)
  if (!bearer) return []
  const rows = await db
    .select()
    .from(deliveries)
    .where(eq(deliveries.assignedBearerId, bearer.id))
    .orderBy(desc(deliveries.createdAt))
    .limit(50)
  const result = []
  for (const row of rows) result.push(await serializeDelivery(row, user))
  return result
}

export async function advanceBearerStatus(user: UserRow, deliveryId: string, nextStatus?: string) {
  const bearer = await requireBearerRow(user)
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job || job.assignedBearerId !== bearer.id) throw new AppError('Delivery not found.', 404)
  const target = nextStatus || NEXT_STATUS[job.status]
  if (!target) throw new AppError('This job cannot move forward yet.')
  if (NEXT_STATUS[job.status] !== target && !(job.status === 'en_route_dropoff' && target === 'delivered_pending_capture')) {
    throw new AppError('Move the delivery to the next step.')
  }
  const patch: Partial<typeof deliveries.$inferInsert> = { status: target, updatedAt: new Date() }
  if (target === 'picked_up') patch.pickedUpAt = new Date()
  await db.update(deliveries).set(patch).where(eq(deliveries.id, job.id))
  await addEvent(job.id, user, 'status', job.status, target)
  publishRoom(deliveryRoom(job.id), { type: 'status', status: target, delivery_id: job.id })
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return serializeDelivery(updated!, user)
}

export async function scanFreightPickup(user: UserRow, deliveryId: string, code: string) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job || job.sourceType !== 'freight_handoff') throw new AppError('This job is not a freight handoff.')
  const ids = job.freightPackageIds ?? (job.freightPackageId ? [job.freightPackageId] : [])
  const pkgs = ids.length ? await db.select().from(packages).where(inArray(packages.id, ids)) : []
  const match = pkgs.some(
    (pkg) => pkg.trackingNumber.toLowerCase() === code.trim().toLowerCase() || pkg.id === code.trim(),
  )
  if (!match) throw new AppError('Scan the freight label for this job.')
  if (job.status === 'assigned') {
    await advanceBearerStatus(user, deliveryId, 'en_route_pickup')
  }
  const [fresh] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  if (fresh?.status === 'en_route_pickup') {
    return advanceBearerStatus(user, deliveryId, 'picked_up')
  }
  if (fresh?.status === 'picked_up') {
    return advanceBearerStatus(user, deliveryId, 'in_progress')
  }
  throw new AppError('This freight job is not ready for pickup scan.')
}

export async function verifyPodAndComplete(user: UserRow, deliveryId: string, code: string) {
  const bearer = await requireBearerRow(user)
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job || job.assignedBearerId !== bearer.id) throw new AppError('Delivery not found.', 404)
  if (!['en_route_dropoff', 'in_progress', 'delivered_pending_capture'].includes(job.status)) {
    throw new AppError('Enter the POD code at drop-off.')
  }
  if (job.podCodeHash !== hashToken(code.trim())) throw new AppError('POD code does not match.')
  await db
    .update(deliveries)
    .set({
      status: 'delivered_pending_capture',
      podVerifiedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(deliveries.id, job.id))
  await addEvent(job.id, user, 'pod_verified', job.status, 'delivered_pending_capture')
  const edgeCaptured = await requestEdgeCapture(job.id)
  if (!edgeCaptured) await finalizeDeliveryCapture(job.id)
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return serializeDelivery(updated!, user)
}

export async function finalizeDeliveryCapture(deliveryId: string) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  if (job.status === 'completed') {
    return { mode: 'already_completed', captured_cents: job.finalAmountCents ?? job.estimatedAmountCents }
  }
  if (!job.podVerifiedAt && job.status !== 'delivered_pending_capture') {
    throw new AppError('Capture requires a verified proof of delivery.')
  }
  const capture = await captureAfterAdjustment(job.id)
  await db
    .update(deliveries)
    .set({
      status: 'completed',
      completedAt: new Date(),
      finalAmountCents: job.finalAmountCents ?? job.estimatedAmountCents,
      updatedAt: new Date(),
    })
    .where(eq(deliveries.id, job.id))
  if (job.assignedBearerId) {
    const [bearer] = await db.select().from(bearers).where(eq(bearers.id, job.assignedBearerId)).limit(1)
    if (bearer) {
      await db
        .update(bearers)
        .set({ completedCount: bearer.completedCount + 1, updatedAt: new Date() })
        .where(eq(bearers.id, bearer.id))
    }
  }
  await settleCourierPayout(job.id)
  await awardDeliveryPoints(job.customerId, job.id, job.finalAmountCents ?? job.estimatedAmountCents, job.reference)
  if (job.sourceType === 'freight_handoff') {
    const ids = job.freightPackageIds ?? (job.freightPackageId ? [job.freightPackageId] : [])
    if (ids.length) {
      await db.update(packages).set({ status: 'delivered', updatedAt: new Date() }).where(inArray(packages.id, ids))
    }
  }
  await recordNotification(job.customerId, 'Delivery complete', `${job.reference} was delivered.`, 'local_delivery')
  publishRoom(deliveryRoom(job.id), { type: 'completed', delivery_id: job.id })
  return capture
}

export async function reviewDeliveryPhoto(deliveryId: string, approved: boolean, admin: UserRow) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  await db
    .update(deliveries)
    .set({ needsPhotoReview: !approved, updatedAt: new Date() })
    .where(eq(deliveries.id, job.id))
  await addEvent(job.id, admin, 'photo_review', job.status, job.status, approved ? 'approved' : 'needs_follow_up')
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return serializeDelivery(updated!, admin)
}

export async function markDeliveryException(user: UserRow, deliveryId: string, reason: string) {
  const bearer = await requireBearerRow(user)
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job || job.assignedBearerId !== bearer.id) throw new AppError('Delivery not found.', 404)
  if (!reason.trim()) throw new AppError('Enter an exception reason.')
  await db
    .update(deliveries)
    .set({ status: 'exception', exceptionReason: reason.trim().slice(0, 500), updatedAt: new Date() })
    .where(eq(deliveries.id, job.id))
  await addEvent(job.id, user, 'exception', job.status, 'exception', reason.trim())
  publishRoom(deliveryRoom(job.id), { type: 'exception', delivery_id: job.id })
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return serializeDelivery(updated!, user)
}

export async function deliveryOpsMetrics() {
  const rows = await db.select().from(deliveries)
  const open = rows.filter((row) => OPEN_DELIVERY_STATUSES.includes(row.status as (typeof OPEN_DELIVERY_STATUSES)[number]))
  const slaBreaches = open.filter((row) => {
    if (!row.estimatedDeliveryEnd) return false
    return row.estimatedDeliveryEnd.getTime() < Date.now()
  })
  return {
    open_jobs: open.length,
    pending_dispatch: rows.filter((row) => row.status === 'pending_dispatch').length,
    exceptions: rows.filter((row) => row.status === 'exception').length,
    photo_review: rows.filter((row) => row.needsPhotoReview).length,
    sla_alerts: slaBreaches.length,
    completed: rows.filter((row) => row.status === 'completed').length,
  }
}

export async function updateBearerGps(user: UserRow, deliveryId: string, lat: number, lng: number) {
  const bearer = await requireBearerRow(user)
  const coords = assertCoord(lat, lng)
  await db
    .update(bearers)
    .set({
      lastLat: String(coords.lat),
      lastLng: String(coords.lng),
      lastSeenAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(bearers.id, bearer.id))
  if (deliveryId) {
    const [job] = await db
      .select()
      .from(deliveries)
      .where(and(eq(deliveries.id, deliveryId), eq(deliveries.assignedBearerId, bearer.id)))
      .limit(1)
    let etaSeconds: number | null = job?.durationSeconds ?? null
    if (job) {
      const destination =
        ['picked_up', 'in_progress', 'en_route_dropoff'].includes(job.status)
          ? { lat: Number(job.dropoffLat), lng: Number(job.dropoffLng) }
          : { lat: Number(job.pickupLat), lng: Number(job.pickupLng) }
      try {
        const route = await quoteRoute(coords, destination, bearer.vehicleType)
        const remaining = haversineMeters(coords, destination)
        const quotedSeconds = job.durationSeconds ?? 1800
        const quotedDistance = job.distanceMeters ?? remaining
        const implausible =
          remaining > Math.max(quotedDistance * 5, 80_000) &&
          route.duration_seconds > Math.max(quotedSeconds * 8, 3 * 3600)
        etaSeconds = implausible ? quotedSeconds : route.duration_seconds
        const etaEnd = new Date(Date.now() + etaSeconds * 1000)
        await db
          .update(deliveries)
          .set({
            lastBearerLat: String(coords.lat),
            lastBearerLng: String(coords.lng),
            lastGpsAt: new Date(),
            durationSeconds: etaSeconds,
            estimatedDeliveryEnd: etaEnd,
            updatedAt: new Date(),
          })
          .where(eq(deliveries.id, job.id))
      } catch {
        await db
          .update(deliveries)
          .set({
            lastBearerLat: String(coords.lat),
            lastBearerLng: String(coords.lng),
            lastGpsAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(deliveries.id, job.id))
      }
    }
    publishRoom(deliveryRoom(deliveryId), {
      type: 'gps',
      delivery_id: deliveryId,
      lat: coords.lat,
      lng: coords.lng,
      eta_seconds: etaSeconds,
      at: new Date().toISOString(),
    })
  }
  publishRoom(dispatchRoom(), {
    type: 'bearer_gps',
    bearer_id: bearer.id,
    lat: coords.lat,
    lng: coords.lng,
  })
  return { ok: true }
}

export async function releaseExpiredInternalPriority() {
  const now = new Date()
  await db
    .update(deliveries)
    .set({ dispatchScope: 'open_pool', updatedAt: now })
    .where(
      and(
        eq(deliveries.status, 'pending_dispatch'),
        eq(deliveries.dispatchScope, 'internal_priority'),
        isNotNull(deliveries.externalReleaseAt),
        lte(deliveries.externalReleaseAt, now),
      ),
    )
}

export async function setDispatchScope(deliveryId: string, scope: string, admin: UserRow) {
  if (!['internal_only', 'internal_priority', 'open_pool'].includes(scope)) {
    throw new AppError('Choose a dispatch scope.')
  }
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  await db
    .update(deliveries)
    .set({
      dispatchScope: scope,
      externalReleaseAt: scope === 'internal_priority' ? new Date(Date.now() + 20 * 60 * 1000) : null,
      updatedAt: new Date(),
    })
    .where(eq(deliveries.id, job.id))
  await addEvent(job.id, admin, 'dispatch_scope', job.status, job.status, scope)
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return serializeDelivery(updated!, admin)
}

export async function cancelDelivery(user: UserRow, deliveryId: string) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  if (user.role === 'customer' && job.customerId !== user.id) throw new AppError('Delivery not found.', 404)
  if (!['pending_payment', 'pending_dispatch'].includes(job.status) && user.role !== 'admin') {
    throw new AppError('This delivery can no longer be cancelled.')
  }
  await voidDeliveryPayment(job.id).catch(() => null)
  await db
    .update(deliveries)
    .set({ status: 'cancelled', cancelledAt: new Date(), updatedAt: new Date() })
    .where(eq(deliveries.id, job.id))
  return { ok: true }
}

export async function searchDeliveries(query: string) {
  const q = `%${query.trim()}%`
  return db
    .select()
    .from(deliveries)
    .where(or(like(deliveries.reference, q), like(deliveries.pickupLine, q), like(deliveries.dropoffLine, q)))
    .limit(50)
}

export { bearerToDict }
