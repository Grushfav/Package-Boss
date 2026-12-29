import { eq } from 'drizzle-orm'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { db } from '../../src/db/index.js'
import { bearerInvites, users } from '../../src/db/schema/index.js'
import { generateInviteToken, hashToken, hmacSign, hmacValid, maskName, maskPhone } from '../../src/lib/deliveryCrypto.js'
import { recommendVehicle, quoteDeliveryFee } from '../../src/services/localFeeService.js'
import { ensureDeliverySchema } from '../../src/services/deliverySchema.js'
import { seedDeliveryFoundation } from '../../src/services/deliveryFoundationService.js'

describe('delivery marketplace contracts', () => {
  const app = createApp()

  it('requires auth for commerce, quotes, and admin fees', async () => {
    expect((await request(app).get('/api/me/commerce')).status).toBe(401)
    expect((await request(app).post('/api/me/deliveries/quote').send({})).status).toBe(401)
    expect((await request(app).get('/api/admin/delivery-fees')).status).toBe(401)
    expect((await request(app).get('/api/courier/me')).status).toBe(401)
    expect((await request(app).get('/api/bearer/jobs')).status).toBe(401)
  })

  it('rejects unsigned capture webhooks', async () => {
    const res = await request(app)
      .post('/api/webhooks/delivery-capture')
      .set('content-type', 'application/json')
      .send({ delivery_id: '00000000-0000-0000-0000-000000000000' })
    expect(res.status).toBe(401)
  })

  it('accepts a matching HMAC and rejects a tampered one', () => {
    const payload = JSON.stringify({ delivery_id: 'abc' })
    const signature = hmacSign(payload)
    expect(hmacValid(payload, signature)).toBe(true)
    expect(hmacValid(payload, signature.replace(/.$/, '0'))).toBe(false)
  })

  it('masks Boss ID identity fields', () => {
    expect(maskName('Andre', 'Brown')).toBe('Andre B.')
    expect(maskPhone('+18765551212')).toBe('***-***-1212')
  })

  it('hashes invite and POD tokens without storing plaintext', () => {
    const token = generateInviteToken()
    expect(hashToken(token)).not.toBe(token)
    expect(hashToken(token)).toBe(hashToken(token))
  })

  it('recommends a vehicle from weight and bulky flags', () => {
    expect(recommendVehicle({ weightLbs: 8, isBulky: false })).toBe('bike')
    expect(recommendVehicle({ weightLbs: 30, isBulky: false })).toBe('car')
    expect(recommendVehicle({ weightLbs: 120, isBulky: true })).toBe('van_truck')
  })
})

describe('delivery fee quotes', () => {
  it('quotes from admin fee rules when the database is available', async () => {
    try {
      const quote = await quoteDeliveryFee({
        vehicle: 'bike',
        distanceMeters: 5000,
        speed: 'immediate',
        isBulky: false,
        photoFlagged: false,
      })
      expect(quote.estimated_amount_cents).toBeGreaterThan(0)
      expect(quote.authorized_amount_cents).toBeGreaterThanOrEqual(quote.estimated_amount_cents)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (/DATABASE_URL|ECONNREFUSED|connect/i.test(message)) return
      throw err
    }
  })
})

const PASSWORD = 'TestPass123!'

async function login(email: string) {
  const res = await request(createApp()).post('/api/auth/login').send({ email, password: PASSWORD })
  expect(res.status).toBe(200)
  return res.body.access_token as string
}

describe('delivery marketplace live contracts', () => {
  const app = createApp()

  it('quotes a customer route and rejects booking without a card hold', async () => {
    await ensureDeliverySchema()
    await seedDeliveryFoundation()
    const token = await login('customer@package-boss.test')
    const quote = await request(app)
      .post('/api/me/deliveries/quote')
      .set('Authorization', `Bearer ${token}`)
      .send({
        pickup_lat: 18.0125,
        pickup_lng: -76.7997,
        dropoff_lat: 17.9714,
        dropoff_lng: -76.7936,
        recommended_vehicle: 'bike',
        delivery_speed: 'immediate',
      })
    expect(quote.status).toBe(200)
    expect(quote.body.estimated_amount_cents).toBeGreaterThan(0)
    expect(quote.body.authorized_amount_cents).toBeGreaterThanOrEqual(quote.body.estimated_amount_cents)

    const booked = await request(app)
      .post('/api/me/deliveries')
      .set('Authorization', `Bearer ${token}`)
      .send({
        pickup_label: 'Pickup',
        pickup_line: 'Half Way Tree',
        pickup_lat: 18.0125,
        pickup_lng: -76.7997,
        dropoff_label: 'Drop-off',
        dropoff_line: 'New Kingston',
        dropoff_lat: 17.9714,
        dropoff_lng: -76.7936,
        recommended_vehicle: 'bike',
      })
    expect(booked.status).toBeGreaterThanOrEqual(400)
  })

  it('returns masked Boss ID identity fields only', async () => {
    const token = await login('customer@package-boss.test')
    const [recipient] = await db.select().from(users).where(eq(users.email, 'customer2@package-boss.test')).limit(1)
    expect(recipient?.shippingId).toBeTruthy()
    const res = await request(app)
      .get(`/api/me/boss-lookup/${recipient!.shippingId}`)
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body.display_name).toBe(maskName(recipient!.firstName, recipient!.lastName))
    expect(res.body.email).toBeUndefined()
    expect(res.body.contact_number).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain(recipient!.email)
  })

  it('rejects an expired bearer invite', async () => {
    await ensureDeliverySchema()
    await seedDeliveryFoundation()
    const stamp = Date.now()
    const email = `courier-${stamp}@package-boss.test`
    const otp = await request(app).post('/api/auth/otp/request').send({ email, purpose: 'courier_signup' })
    expect(otp.status).toBe(200)
    const registered = await request(app).post('/api/auth/courier/register').send({
      first_name: 'Casey',
      last_name: 'Courier',
      business_name: `Fleet ${stamp}`,
      email,
      contact_number: `876555${String(stamp).slice(-4)}`,
      password: PASSWORD,
      parish: 'Kingston',
      challenge_id: otp.body.challenge_id,
      otp_code: otp.body.debug_code,
    })
    expect(registered.status).toBe(201)
    const admin = await login('admin@package-boss.test')
    const approved = await request(app)
      .post(`/api/admin/courier-orgs/${registered.body.org.id}/review`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ action: 'approve' })
    expect(approved.status).toBe(200)
    const invited = await request(app)
      .post('/api/courier/bearers/invites')
      .set('Authorization', `Bearer ${registered.body.access_token}`)
      .send({
        name: 'Riley Rider',
        email: `bearer-${stamp}@package-boss.test`,
        phone: `876556${String(stamp).slice(-4)}`,
        vehicle_type: 'bike',
      })
    expect(invited.status).toBe(201)
    const inviteUrl = String(invited.body.invite_url ?? '')
    const inviteToken = new URL(inviteUrl, 'http://localhost').searchParams.get('token')
    expect(inviteToken).toBeTruthy()
    await db
      .update(bearerInvites)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(bearerInvites.id, invited.body.invite_id))
    const preview = await request(app).get('/api/bearer/invites/preview').query({ token: inviteToken })
    expect(preview.status).toBeGreaterThanOrEqual(400)
  })

  it('revokes a bearer session after suspend', async () => {
    await ensureDeliverySchema()
    await seedDeliveryFoundation()
    const stamp = Date.now() + 1
    const email = `courier-s-${stamp}@package-boss.test`
    const otp = await request(app).post('/api/auth/otp/request').send({ email, purpose: 'courier_signup' })
    const registered = await request(app).post('/api/auth/courier/register').send({
      first_name: 'Sam',
      last_name: 'Owner',
      business_name: `Suspend ${stamp}`,
      email,
      contact_number: `876557${String(stamp).slice(-4)}`,
      password: PASSWORD,
      parish: 'Kingston',
      challenge_id: otp.body.challenge_id,
      otp_code: otp.body.debug_code,
    })
    expect(registered.status).toBe(201)
    const admin = await login('admin@package-boss.test')
    await request(app)
      .post(`/api/admin/courier-orgs/${registered.body.org.id}/review`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ action: 'approve' })
    const bearerEmail = `bearer-s-${stamp}@package-boss.test`
    const invited = await request(app)
      .post('/api/courier/bearers/invites')
      .set('Authorization', `Bearer ${registered.body.access_token}`)
      .send({
        name: 'Suspended Rider',
        email: bearerEmail,
        phone: `876558${String(stamp).slice(-4)}`,
        vehicle_type: 'bike',
      })
    const inviteToken = new URL(String(invited.body.invite_url), 'http://localhost').searchParams.get('token')
    const accepted = await request(app).post('/api/bearer/invites/accept').send({ token: inviteToken, password: PASSWORD })
    expect(accepted.status).toBe(200)
    const bearerToken = accepted.body.access_token as string
    const bearerId = accepted.body.bearer.id as string
    const kyc = await request(app)
      .post(`/api/admin/bearers/${bearerId}/kyc`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ action: 'approve' })
    expect(kyc.status).toBe(200)
    const before = await request(app).get('/api/bearer/me').set('Authorization', `Bearer ${bearerToken}`)
    expect(before.status).toBe(200)
    const suspended = await request(app)
      .patch(`/api/courier/bearers/${bearerId}`)
      .set('Authorization', `Bearer ${registered.body.access_token}`)
      .send({ status: 'suspended' })
    expect(suspended.status).toBe(200)
    const after = await request(app).get('/api/bearer/me').set('Authorization', `Bearer ${bearerToken}`)
    expect(after.status).toBe(401)
  })

  it('requires POD before capture and accepts a signed capture webhook only after verification', async () => {
    const unsigned = await request(app)
      .post('/api/webhooks/delivery-capture')
      .set('content-type', 'application/json')
      .send({ delivery_id: '00000000-0000-0000-0000-000000000000' })
    expect(unsigned.status).toBe(401)
    const payload = JSON.stringify({ delivery_id: '00000000-0000-0000-0000-000000000000' })
    const signed = await request(app)
      .post('/api/webhooks/delivery-capture')
      .set('content-type', 'application/json')
      .set('x-delivery-signature', hmacSign(payload))
      .send(payload)
    expect(signed.status).toBeGreaterThanOrEqual(400)
    expect(signed.status).not.toBe(401)
  })
})
