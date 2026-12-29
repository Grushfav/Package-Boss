import { eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { courierOrgs, courierVehicles, users } from '../db/schema/index.js'
import { JAMAICA_PARISHES } from '../constants.js'
import { hashPassword } from './authService.js'
import { generateShippingId } from './shippingIdService.js'
import { seedFeeRules } from './localFeeService.js'

const INTERNAL_EMAIL = 'fleet@packageboss.internal'

export async function seedDeliveryFoundation() {
  await seedFeeRules()
  let [owner] = await db.select().from(users).where(eq(users.email, INTERNAL_EMAIL)).limit(1)
  if (!owner) {
    const shippingId = await generateShippingId()
    const [created] = await db
      .insert(users)
      .values({
        email: INTERNAL_EMAIL,
        passwordHash: hashPassword(`internal-${crypto.randomUUID()}`),
        firstName: 'Package',
        lastName: 'Boss Fleet',
        contactNumber: '+18765550000',
        parish: 'Kingston',
        shippingId,
        role: 'courier_owner',
        accountType: 'business',
        companyName: 'Package Boss Fleet',
        isActive: true,
        mustSetPassword: false,
        tokenVersion: 0,
        whatsappOptIn: false,
      })
      .returning()
    owner = created!
  }

  let [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.orgType, 'internal')).limit(1)
  if (!org) {
    const [created] = await db
      .insert(courierOrgs)
      .values({
        ownerUserId: owner.id,
        orgType: 'internal',
        businessName: 'Package Boss Fleet',
        contactEmail: INTERNAL_EMAIL,
        parishes: [...JAMAICA_PARISHES],
        acceptedTiers: ['food', 'small_parcel', 'bulky'],
        vehicleTypes: ['bike', 'car', 'van_truck'],
        status: 'approved',
      })
      .returning()
    org = created!
  }

  const vehicles = await db.select().from(courierVehicles).where(eq(courierVehicles.orgId, org.id))
  if (vehicles.length === 0) {
    await db.insert(courierVehicles).values([
      { orgId: org.id, vehicleType: 'bike', make: 'Honda', color: 'Black', plateNumber: 'PB-BIKE-1', shared: true },
      { orgId: org.id, vehicleType: 'car', make: 'Toyota', color: 'White', plateNumber: 'PB-CAR-1', shared: true },
      { orgId: org.id, vehicleType: 'van_truck', make: 'Nissan', color: 'White', plateNumber: 'PB-VAN-1', shared: true },
    ])
  }
}

export async function getInternalOrg() {
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.orgType, 'internal')).limit(1)
  return org ?? null
}
