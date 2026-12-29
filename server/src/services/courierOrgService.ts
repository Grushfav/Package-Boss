import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  courierOrgDocuments,
  courierOrgs,
  courierVehicles,
  users,
  type UserRow,
} from '../db/schema/index.js'
import { JAMAICA_PARISHES } from '../constants.js'
import { AppError } from '../lib/errors.js'
import { utcIsoformat } from '../lib/dates.js'
import { hashPassword, normalizePhone, validatePassword } from './authService.js'
import { generateShippingId } from './shippingIdService.js'
import { accessTokenForUser, bumpTokenVersion } from './tokenService.js'
import { userToDict } from '../lib/serializers/user.js'
import { verifyOtp } from './otpService.js'
import { publicObjectUrl } from './r2UploadService.js'

function orgToDict(org: typeof courierOrgs.$inferSelect, docs: (typeof courierOrgDocuments.$inferSelect)[] = []) {
  return {
    id: org.id,
    owner_user_id: org.ownerUserId,
    org_type: org.orgType,
    business_name: org.businessName,
    trn: org.trn,
    registration_number: org.registrationNumber,
    contact_email: org.contactEmail,
    contact_phone: org.contactPhone,
    parishes: org.parishes ?? [],
    payout_bank_name: org.payoutBankName,
    payout_account_name: org.payoutAccountName,
    payout_account_number: org.payoutAccountNumber,
    accepted_tiers: org.acceptedTiers ?? [],
    vehicle_types: org.vehicleTypes ?? [],
    service_hours: org.serviceHours,
    status: org.status,
    review_reason: org.reviewReason,
    reviewed_at: utcIsoformat(org.reviewedAt),
    created_at: utcIsoformat(org.createdAt),
    documents: docs.map((doc) => ({
      id: doc.id,
      doc_type: doc.docType,
      object_key: doc.objectKey,
      url: publicObjectUrl(doc.objectKey),
      status: doc.status,
      review_reason: doc.reviewReason,
      expires_at: utcIsoformat(doc.expiresAt),
    })),
  }
}

export async function getOrgForOwner(user: UserRow) {
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.ownerUserId, user.id)).limit(1)
  return org ?? null
}

export async function requireOwnerOrg(user: UserRow) {
  const org = await getOrgForOwner(user)
  if (!org) throw new AppError('Courier organization not found.', 404)
  return org
}

export async function registerCourierOwner(data: Record<string, unknown>) {
  const email = String(data.email ?? '').trim().toLowerCase()
  const password = String(data.password ?? '')
  const firstName = String(data.first_name ?? '').trim()
  const lastName = String(data.last_name ?? '').trim()
  const businessName = String(data.business_name ?? '').trim()
  if (!email || !firstName || !lastName || !businessName) throw new AppError('Complete the courier signup form.')
  validatePassword(password)
  const phone = normalizePhone(String(data.contact_number ?? data.phone ?? ''))
  await verifyOtp(String(data.challenge_id ?? ''), String(data.otp_code ?? ''), 'courier_signup')

  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  if (existing) throw new AppError('An account with that email already exists.')

  const shippingId = await generateShippingId()
  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash: hashPassword(password),
      firstName,
      lastName,
      contactNumber: phone,
      parish: String(data.parish ?? 'Kingston'),
      shippingId,
      role: 'courier_owner',
      accountType: 'business',
      mustSetPassword: false,
      tokenVersion: 0,
      whatsappOptIn: false,
      isActive: true,
      companyName: businessName,
      trn: data.trn ? String(data.trn).trim() : null,
    })
    .returning()

  const parishes = Array.isArray(data.parishes)
    ? data.parishes.map(String).filter((p) => (JAMAICA_PARISHES as readonly string[]).includes(p))
    : []

  const [org] = await db
    .insert(courierOrgs)
    .values({
      ownerUserId: user!.id,
      orgType: 'external',
      businessName,
      trn: data.trn ? String(data.trn).trim() : null,
      registrationNumber: data.registration_number ? String(data.registration_number).trim() : null,
      contactEmail: email,
      contactPhone: phone,
      parishes,
      payoutBankName: data.payout_bank_name ? String(data.payout_bank_name) : null,
      payoutAccountName: data.payout_account_name ? String(data.payout_account_name) : null,
      payoutAccountNumber: data.payout_account_number ? String(data.payout_account_number) : null,
      status: 'pending_review',
    })
    .returning()

  return {
    access_token: accessTokenForUser(user!),
    user: userToDict(user!),
    org: orgToDict(org!),
  }
}

export async function getCourierProfile(user: UserRow) {
  const org = await requireOwnerOrg(user)
  const docs = await db.select().from(courierOrgDocuments).where(eq(courierOrgDocuments.orgId, org.id))
  const vehicles = await db.select().from(courierVehicles).where(eq(courierVehicles.orgId, org.id))
  return {
    org: orgToDict(org, docs),
    vehicles: vehicles.map((vehicle) => ({
      id: vehicle.id,
      vehicle_type: vehicle.vehicleType,
      make: vehicle.make,
      color: vehicle.color,
      plate_number: vehicle.plateNumber,
      shared: vehicle.shared,
    })),
  }
}

export async function updateCourierProfile(user: UserRow, data: Record<string, unknown>) {
  const org = await requireOwnerOrg(user)
  const parishes = Array.isArray(data.parishes)
    ? data.parishes.map(String).filter((p) => (JAMAICA_PARISHES as readonly string[]).includes(p))
    : org.parishes
  await db
    .update(courierOrgs)
    .set({
      businessName: data.business_name ? String(data.business_name).trim() : org.businessName,
      trn: data.trn != null ? String(data.trn).trim() : org.trn,
      registrationNumber:
        data.registration_number != null ? String(data.registration_number).trim() : org.registrationNumber,
      parishes,
      payoutBankName: data.payout_bank_name != null ? String(data.payout_bank_name) : org.payoutBankName,
      payoutAccountName: data.payout_account_name != null ? String(data.payout_account_name) : org.payoutAccountName,
      payoutAccountNumber:
        data.payout_account_number != null ? String(data.payout_account_number) : org.payoutAccountNumber,
      acceptedTiers: Array.isArray(data.accepted_tiers) ? data.accepted_tiers.map(String) : org.acceptedTiers,
      vehicleTypes: Array.isArray(data.vehicle_types) ? data.vehicle_types.map(String) : org.vehicleTypes,
      serviceHours:
        data.service_hours && typeof data.service_hours === 'object'
          ? (data.service_hours as Record<string, unknown>)
          : org.serviceHours,
      updatedAt: new Date(),
    })
    .where(eq(courierOrgs.id, org.id))
  return getCourierProfile(user)
}

export async function addCourierDocument(user: UserRow, docType: string, objectKey: string) {
  const org = await requireOwnerOrg(user)
  if (!docType || !objectKey) throw new AppError('Upload a document.')
  await db.insert(courierOrgDocuments).values({
    orgId: org.id,
    docType,
    objectKey,
  })
  return getCourierProfile(user)
}

export async function addCourierVehicle(user: UserRow, data: Record<string, unknown>) {
  const org = await requireOwnerOrg(user)
  const plate = String(data.plate_number ?? '').trim().toUpperCase()
  const vehicleType = String(data.vehicle_type ?? '').trim()
  if (!plate || !['bike', 'car', 'van_truck'].includes(vehicleType)) {
    throw new AppError('Enter vehicle type and plate number.')
  }
  await db.insert(courierVehicles).values({
    orgId: org.id,
    vehicleType,
    make: data.make ? String(data.make) : null,
    color: data.color ? String(data.color) : null,
    plateNumber: plate,
    shared: Boolean(data.shared),
  })
  return getCourierProfile(user)
}

export async function listCourierOrgsForAdmin(status?: string) {
  const rows = status
    ? await db.select().from(courierOrgs).where(eq(courierOrgs.status, status)).orderBy(desc(courierOrgs.createdAt))
    : await db.select().from(courierOrgs).orderBy(desc(courierOrgs.createdAt))
  const result = []
  for (const org of rows) {
    const docs = await db.select().from(courierOrgDocuments).where(eq(courierOrgDocuments.orgId, org.id))
    result.push(orgToDict(org, docs))
  }
  return result
}

export async function reviewCourierOrg(
  orgId: string,
  action: 'approve' | 'reject' | 'suspend',
  reason: string | undefined,
  admin: UserRow,
) {
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, orgId)).limit(1)
  if (!org) throw new AppError('Courier organization not found.', 404)
  const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'suspended'
  if (action !== 'approve' && !reason?.trim()) throw new AppError('Enter a reason.')
  await db
    .update(courierOrgs)
    .set({
      status,
      reviewReason: reason?.trim() || null,
      reviewedAt: new Date(),
      reviewedById: admin.id,
      updatedAt: new Date(),
    })
    .where(eq(courierOrgs.id, org.id))
  if (action === 'suspend') {
    const [owner] = await db.select().from(users).where(eq(users.id, org.ownerUserId)).limit(1)
    if (owner) await bumpTokenVersion(owner)
  }
  const docs = await db.select().from(courierOrgDocuments).where(eq(courierOrgDocuments.orgId, org.id))
  const [updated] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, org.id)).limit(1)
  return orgToDict(updated!, docs)
}

export async function requireApprovedOrg(orgId: string) {
  const [org] = await db
    .select()
    .from(courierOrgs)
    .where(and(eq(courierOrgs.id, orgId), eq(courierOrgs.status, 'approved')))
    .limit(1)
  if (!org) throw new AppError('Courier organization is not approved.', 403)
  return org
}
