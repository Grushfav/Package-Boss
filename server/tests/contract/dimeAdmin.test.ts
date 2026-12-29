import { eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { db } from '../../src/db/index.js'
import {
  dimePaymentAttempts,
  dimeRefunds,
  dimeSavedCards,
  users,
} from '../../src/db/schema/index.js'
import { encryptSecret } from '../../src/services/dimeCrypto.js'
import { ensureDimeSchema } from '../../src/services/dimeSchema.js'

const PASSWORD = 'TestPass123!'
const app = createApp()

async function login(email: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD })
  expect(res.status).toBe(200)
  return {
    token: res.body.access_token as string,
    userId: res.body.user.id as string,
  }
}

describe('Dime Pay admin routes', () => {
  const createdCardIds: string[] = []
  const createdAttemptIds: string[] = []
  const createdRefundIds: string[] = []

  beforeAll(async () => {
    await ensureDimeSchema()
  })

  afterAll(async () => {
    for (const id of createdRefundIds) {
      await db.delete(dimeRefunds).where(eq(dimeRefunds.id, id))
    }
    for (const id of createdAttemptIds) {
      await db.delete(dimeRefunds).where(eq(dimeRefunds.attemptId, id))
      await db.delete(dimePaymentAttempts).where(eq(dimePaymentAttempts.id, id))
    }
    for (const id of createdCardIds) {
      await db.delete(dimeSavedCards).where(eq(dimeSavedCards.id, id))
    }
  })

  it('rejects customer and clerk access to Dime admin routes', async () => {
    const customer = await login('customer@package-boss.test')
    const clerk = await login('clerk@package-boss.test')

    const customerRes = await request(app)
      .get('/api/admin/dime/attempts')
      .set('Authorization', `Bearer ${customer.token}`)
    const clerkRes = await request(app)
      .get('/api/admin/dime/cards')
      .set('Authorization', `Bearer ${clerk.token}`)

    expect(customerRes.status).toBe(403)
    expect(clerkRes.status).toBe(403)
  })

  it('lets admin list saved cards without returning tokens', async () => {
    const admin = await login('admin@package-boss.test')
    const [customer] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'customer@package-boss.test'))
      .limit(1)
    expect(customer).toBeTruthy()

    const cardId = randomUUID()
    createdCardIds.push(cardId)
    await db.insert(dimeSavedCards).values({
      id: cardId,
      customerId: customer!.id,
      cardRequestToken: 'crq_admin_test_token',
      cardTokenEncrypted: encryptSecret('crd_secret_admin_test'),
      brand: 'mastercard',
      lastFour: '4444',
      expiry: '02/30',
    })

    const res = await request(app)
      .get('/api/admin/dime/cards')
      .query({ q: '4444', include_disabled: '1' })
      .set('Authorization', `Bearer ${admin.token}`)

    expect(res.status).toBe(200)
    const payload = JSON.stringify(res.body)
    expect(payload).not.toContain('card_token_encrypted')
    expect(payload).not.toContain('cardTokenEncrypted')
    expect(payload).not.toContain('crd_secret_admin_test')
    expect(payload).not.toContain('crq_admin_test_token')
    expect(payload).not.toContain('card_request_token')
    expect(res.body.cards.some((card: { id: string; last_four: string }) => card.id === cardId)).toBe(
      true,
    )
  })

  it('rejects reconcile for a paid attempt and refunds above the remaining balance', async () => {
    const admin = await login('admin@package-boss.test')
    const [customer] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'customer@package-boss.test'))
      .limit(1)
    expect(customer).toBeTruthy()

    const attemptId = randomUUID()
    createdAttemptIds.push(attemptId)
    await db.insert(dimePaymentAttempts).values({
      id: attemptId,
      customerId: customer!.id,
      originId: randomUUID(),
      packageIds: [],
      amountJmd: '200.00',
      currency: 'JMD',
      status: 'paid',
      providerTransactionToken: 'txn_admin_test_refund',
      paidAt: new Date(),
    })

    const reconcileRes = await request(app)
      .post(`/api/admin/dime/attempts/${attemptId}/reconcile`)
      .set('Authorization', `Bearer ${admin.token}`)
    expect(reconcileRes.status).toBe(400)

    const unpaidId = randomUUID()
    createdAttemptIds.push(unpaidId)
    await db.insert(dimePaymentAttempts).values({
      id: unpaidId,
      customerId: customer!.id,
      originId: randomUUID(),
      packageIds: [],
      amountJmd: '200.00',
      currency: 'JMD',
      status: 'failed',
    })
    const unpaidRefund = await request(app)
      .post(`/api/admin/dime/attempts/${unpaidId}/refunds`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ amount: 50, reason: 'Customer requested refund' })
    expect(unpaidRefund.status).toBe(400)

    const refundId = randomUUID()
    createdRefundIds.push(refundId)
    await db.insert(dimeRefunds).values({
      id: refundId,
      attemptId,
      amountJmd: '150.00',
      reason: 'Partial sandbox refund already recorded',
      status: 'succeeded',
      actorId: admin.userId,
      completedAt: new Date(),
    })

    const overRefund = await request(app)
      .post(`/api/admin/dime/attempts/${attemptId}/refunds`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ amount: 75, reason: 'Amount exceeds remaining balance' })
    expect(overRefund.status).toBe(400)
    expect(String(overRefund.body.error || '')).toMatch(/remaining/i)
  })
})
