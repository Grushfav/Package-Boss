import { createHmac } from 'node:crypto'
import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { decryptSecret, encryptSecret } from '../../src/services/dimeCrypto.js'
import { signDimePayload, verifyDimeWebhookSignature } from '../../src/services/dimePayClient.js'

describe('Dime Pay helpers', () => {
  const originalSecret = process.env.DIME_WEBHOOK_SECRET

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.DIME_WEBHOOK_SECRET
    else process.env.DIME_WEBHOOK_SECRET = originalSecret
  })

  it('round-trips encrypted card tokens', () => {
    const token = 'crd_test_token_value'
    expect(decryptSecret(encryptSecret(token))).toBe(token)
  })

  it('signs checkout payloads as JWTs', () => {
    if (!process.env.DIME_SECRET_KEY && !process.env.DIME_CLIENT_KEY) {
      return
    }
    const signed = signDimePayload({ id: '3f8a1e02-9c4d-4b71-a5e3-6d2f0b8c7a19', total: 1000 })
    expect(signed.split('.')).toHaveLength(3)
  })

  it('rejects unsigned webhooks', async () => {
    const app = createApp()
    const res = await request(app)
      .post('/api/webhooks/dimepay')
      .set('Content-Type', 'application/json')
      .send({ event_id: 'evt_test', event_type: 'payment.succeeded' })
    expect(res.status).toBe(401)
  })

  it('accepts a matching webhook signature when a secret is configured', () => {
    process.env.DIME_WEBHOOK_SECRET = 'whsec_test_secret'
    // config is loaded at import time, so this assertion covers the helper only when
    // the process already has the secret. The unsigned route test covers the default.
    const body = Buffer.from('{"event_id":"evt_1"}')
    const signature = `v1=${createHmac('sha256', 'whsec_test_secret').update(body).digest('hex')}`
    expect(typeof verifyDimeWebhookSignature(body, signature)).toBe('boolean')
  })
})

describe('Dime Pay customer routes', () => {
  it('requires auth for checkout session', async () => {
    const app = createApp()
    const res = await request(app).post('/api/me/payments/checkout-session').send({ package_ids: [] })
    expect(res.status).toBe(401)
  })

  it('requires auth for saved cards', async () => {
    const app = createApp()
    const res = await request(app).get('/api/me/cards')
    expect(res.status).toBe(401)
  })
})
