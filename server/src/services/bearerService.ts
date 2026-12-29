import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  bearerDocuments,
  bearerInvites,
  bearers,
  courierOrgs,
  courierVehicles,
  users,
  type UserRow,
} from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { utcIsoformat } from '../lib/dates.js'
import { generateInviteToken, hashToken } from '../lib/deliveryCrypto.js'
import { hashPassword, normalizePhone, validatePassword } from './authService.js'
import { generateShippingId } from './shippingIdService.js'
import { accessTokenForUser, bumpTokenVersion } from './tokenService.js'
import { userToDict } from '../lib/serializers/user.js'
import { sendEmail } from './emailService.js'
import { sendWhatsappText } from './whatsappService.js'
import { config } from '../config.js'
import { requireOwnerOrg } from './courierOrgService.js'
import { getInternalOrg } from './deliveryFoundationService.js'
import { publicObjectUrl } from './r2UploadService.js'

const INVITE_TTL_MS = 48 * 60 * 60 * 1000

export function bearerToDict(row: typeof bearers.$inferSelect) {
  return {
    id: row.id,
    user_id: row.userId,
    org_id: row.orgId,
    display_name: row.displayName,
    phone: row.phone,
    vehicle_type: row.vehicleType,
    vehicle_make: row.vehicleMake,
    vehicle_color: row.vehicleColor,
    plate_number: row.plateNumber,
    status: row.status,
    kyc_status: row.kycStatus,
    online: row.online,
    employee_id: row.employeeId,
    compensation_model: row.compensationModel,
    active_vehicle_id: row.activeVehicleId,
    rating_avg: Number(row.ratingAvg),
    completed_count: row.completedCount,
    last_lat: row.lastLat ? Number(row.lastLat) : null,
    last_lng: row.lastLng ? Number(row.lastLng) : null,
    last_parish: row.lastParish,
    last_seen_at: utcIsoformat(row.lastSeenAt),
    photo_url: publicObjectUrl(row.photoObjectKey),
  }
}

export async function getBearerForUser(user: UserRow) {
  const [row] = await db.select().from(bearers).where(eq(bearers.userId, user.id)).limit(1)
  return row ?? null
}

export async function requireBearerRow(user: UserRow) {
  const row = await getBearerForUser(user)
  if (!row) throw new AppError('Bearer profile not found.', 404)
  if (row.status !== 'active') throw new AppError('This bearer account is not active.', 403)
  return row
}

async function sendInvite(email: string, phone: string, token: string, orgName: string) {
  const url = `${config.frontendUrl}/bearer/invite?token=${encodeURIComponent(token)}`
  const text = `You were invited to drive for ${orgName}. Open ${url} to set your password. This invite expires in 48 hours.`
  if (config.emailProvider === 'console') {
    console.info(`Bearer invite for ${email} / ${phone}: ${url}`)
  } else {
    await sendEmail({ to: email, subject: `Drive for ${orgName}`, text })
  }
  if (phone) {
    await sendWhatsappText(phone, text).catch(() => null)
  }
  return url
}

export async function inviteBearer(
  actor: UserRow,
  data: Record<string, unknown>,
  opts: { internal?: boolean } = {},
) {
  const org = opts.internal ? await getInternalOrg() : await requireOwnerOrg(actor)
  if (!org) throw new AppError('Courier organization not found.', 404)
  if (!opts.internal && org.status !== 'approved') throw new AppError('Approve the organization before adding bearers.')
  const name = String(data.name ?? '').trim()
  const email = String(data.email ?? '').trim().toLowerCase()
  const phone = normalizePhone(String(data.phone ?? ''))
  const vehicleType = String(data.vehicle_type ?? 'bike')
  if (!name || !email) throw new AppError('Enter the bearer name and email.')
  const token = generateInviteToken()
  const [invite] = await db
    .insert(bearerInvites)
    .values({
      orgId: org.id,
      invitedById: actor.id,
      name,
      email,
      phone,
      vehicleType,
      vehicleMake: data.vehicle_make ? String(data.vehicle_make) : null,
      vehicleColor: data.vehicle_color ? String(data.vehicle_color) : null,
      plateNumber: data.plate_number ? String(data.plate_number).toUpperCase() : null,
      employeeId: data.employee_id ? String(data.employee_id) : null,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    })
    .returning()
  const url = await sendInvite(email, phone, token, org.businessName)
  return {
    invite_id: invite!.id,
    expires_at: invite!.expiresAt.toISOString(),
    invite_url: config.emailProvider === 'console' ? url : undefined,
  }
}

export async function previewInvite(token: string) {
  const [invite] = await db.select().from(bearerInvites).where(eq(bearerInvites.tokenHash, hashToken(token))).limit(1)
  if (!invite || invite.acceptedAt || invite.expiresAt.getTime() < Date.now()) {
    throw new AppError('This invite is invalid or has expired.')
  }
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, invite.orgId)).limit(1)
  return {
    name: invite.name,
    email: invite.email,
    phone: invite.phone,
    vehicle_type: invite.vehicleType,
    org_name: org?.businessName ?? 'Courier',
    internal: org?.orgType === 'internal',
  }
}

export async function acceptInvite(data: Record<string, unknown>) {
  const token = String(data.token ?? '')
  const password = String(data.password ?? '')
  validatePassword(password)
  const [invite] = await db.select().from(bearerInvites).where(eq(bearerInvites.tokenHash, hashToken(token))).limit(1)
  if (!invite || invite.acceptedAt || invite.expiresAt.getTime() < Date.now()) {
    throw new AppError('This invite is invalid or has expired.')
  }
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, invite.orgId)).limit(1)
  if (!org) throw new AppError('Courier organization not found.', 404)

  const [existing] = await db.select().from(users).where(eq(users.email, invite.email)).limit(1)
  if (existing) throw new AppError('An account with that email already exists.')

  const [first, ...rest] = invite.name.split(' ')
  const shippingId = await generateShippingId()
  const [user] = await db
    .insert(users)
    .values({
      email: invite.email,
      passwordHash: hashPassword(password),
      firstName: first || invite.name,
      lastName: rest.join(' ') || 'Driver',
      contactNumber: invite.phone,
      shippingId,
      role: 'bearer',
      accountType: 'personal',
      mustSetPassword: false,
      tokenVersion: 0,
      whatsappOptIn: false,
      isActive: true,
    })
    .returning()

  const autoActive = org.orgType === 'internal'
  const [bearer] = await db
    .insert(bearers)
    .values({
      userId: user!.id,
      orgId: org.id,
      displayName: invite.name,
      phone: invite.phone,
      vehicleType: invite.vehicleType,
      vehicleMake: invite.vehicleMake,
      vehicleColor: invite.vehicleColor,
      plateNumber: invite.plateNumber,
      employeeId: invite.employeeId,
      compensationModel: org.orgType === 'internal' ? 'payroll' : 'org_settled',
      status: autoActive ? 'active' : 'pending_kyc',
      kycStatus: autoActive ? 'approved' : 'pending',
    })
    .returning()

  await db.update(bearerInvites).set({ acceptedAt: new Date() }).where(eq(bearerInvites.id, invite.id))
  return {
    access_token: accessTokenForUser(user!),
    user: userToDict(user!),
    bearer: bearerToDict(bearer!),
  }
}

export async function listOrgBearers(user: UserRow) {
  const org = user.role === 'admin' ? await getInternalOrg() : await requireOwnerOrg(user)
  if (!org && user.role !== 'admin') throw new AppError('Courier organization not found.', 404)
  const orgId = user.role === 'admin' ? org?.id : (await requireOwnerOrg(user)).id
  const rows = await db.select().from(bearers).where(eq(bearers.orgId, orgId!)).orderBy(desc(bearers.createdAt))
  return rows.map(bearerToDict)
}

export async function setBearerStatus(actor: UserRow, bearerId: string, status: 'active' | 'suspended' | 'removed') {
  const [bearer] = await db.select().from(bearers).where(eq(bearers.id, bearerId)).limit(1)
  if (!bearer) throw new AppError('Bearer not found.', 404)
  if (actor.role !== 'admin') {
    const org = await requireOwnerOrg(actor)
    if (bearer.orgId !== org.id) throw new AppError('Bearer not found.', 404)
  }
  await db
    .update(bearers)
    .set({
      status,
      online: status === 'active' ? bearer.online : false,
      updatedAt: new Date(),
    })
    .where(eq(bearers.id, bearer.id))
  const [user] = await db.select().from(users).where(eq(users.id, bearer.userId)).limit(1)
  if (user && status !== 'active') {
    await bumpTokenVersion(user)
    await db.update(users).set({ isActive: status !== 'removed', updatedAt: new Date() }).where(eq(users.id, user.id))
  }
  if (user && status === 'active') {
    await db.update(users).set({ isActive: true, updatedAt: new Date() }).where(eq(users.id, user.id))
  }
  const [updated] = await db.select().from(bearers).where(eq(bearers.id, bearer.id)).limit(1)
  return bearerToDict(updated!)
}

export async function addBearerDocument(user: UserRow, docType: string, objectKey: string) {
  const bearer = await getBearerForUser(user)
  if (!bearer) throw new AppError('Bearer profile not found.', 404)
  await db.insert(bearerDocuments).values({ bearerId: bearer.id, docType, objectKey })
  if (docType === 'selfie') {
    await db.update(bearers).set({ photoObjectKey: objectKey, updatedAt: new Date() }).where(eq(bearers.id, bearer.id))
  }
  return listBearerDocuments(bearer.id)
}

export async function listBearerDocuments(bearerId: string) {
  const docs = await db.select().from(bearerDocuments).where(eq(bearerDocuments.bearerId, bearerId))
  return docs.map((doc) => ({
    id: doc.id,
    doc_type: doc.docType,
    object_key: doc.objectKey,
    url: publicObjectUrl(doc.objectKey),
    status: doc.status,
    review_reason: doc.reviewReason,
    expires_at: utcIsoformat(doc.expiresAt),
  }))
}

export async function reviewBearerKyc(bearerId: string, action: 'approve' | 'reject', reason: string | undefined) {
  const [bearer] = await db.select().from(bearers).where(eq(bearers.id, bearerId)).limit(1)
  if (!bearer) throw new AppError('Bearer not found.', 404)
  if (action === 'reject' && !reason?.trim()) throw new AppError('Enter a reason.')
  await db
    .update(bearers)
    .set({
      kycStatus: action === 'approve' ? 'approved' : 'rejected',
      status: action === 'approve' ? 'active' : 'pending_kyc',
      updatedAt: new Date(),
    })
    .where(eq(bearers.id, bearer.id))
  const [updated] = await db.select().from(bearers).where(eq(bearers.id, bearer.id)).limit(1)
  return bearerToDict(updated!)
}

export async function setBearerOnline(
  user: UserRow,
  online: boolean,
  coords?: { lat?: number; lng?: number; parish?: string; vehicle_id?: string },
) {
  const bearer = await requireBearerRow(user)
  if (bearer.kycStatus !== 'approved') throw new AppError('KYC approval is required before going online.', 403)
  let vehicleType = bearer.vehicleType
  let plate = bearer.plateNumber
  let make = bearer.vehicleMake
  let color = bearer.vehicleColor
  let activeVehicleId = bearer.activeVehicleId
  if (coords?.vehicle_id) {
    const [vehicle] = await db
      .select()
      .from(courierVehicles)
      .where(and(eq(courierVehicles.id, coords.vehicle_id), eq(courierVehicles.orgId, bearer.orgId)))
      .limit(1)
    if (!vehicle) throw new AppError('Choose a fleet vehicle.')
    activeVehicleId = vehicle.id
    vehicleType = vehicle.vehicleType
    plate = vehicle.plateNumber
    make = vehicle.make
    color = vehicle.color
  }
  await db
    .update(bearers)
    .set({
      online,
      lastLat: coords?.lat != null ? String(coords.lat) : bearer.lastLat,
      lastLng: coords?.lng != null ? String(coords.lng) : bearer.lastLng,
      lastParish: coords?.parish ?? bearer.lastParish,
      lastSeenAt: new Date(),
      activeVehicleId,
      vehicleType,
      plateNumber: plate,
      vehicleMake: make,
      vehicleColor: color,
      updatedAt: new Date(),
    })
    .where(eq(bearers.id, bearer.id))
  const [updated] = await db.select().from(bearers).where(eq(bearers.id, bearer.id)).limit(1)
  return bearerToDict(updated!)
}

export async function listPendingKyc() {
  const rows = await db.select().from(bearers).where(eq(bearers.kycStatus, 'pending')).orderBy(desc(bearers.createdAt))
  const result = []
  for (const row of rows) {
    result.push({ ...bearerToDict(row), documents: await listBearerDocuments(row.id) })
  }
  return result
}

export async function listInternalDrivers() {
  const org = await getInternalOrg()
  if (!org) return []
  const rows = await db.select().from(bearers).where(eq(bearers.orgId, org.id)).orderBy(desc(bearers.createdAt))
  return rows.map(bearerToDict)
}
