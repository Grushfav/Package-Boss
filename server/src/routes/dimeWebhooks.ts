import type { Request, Response } from 'express'
import { verifyDimeWebhookSignature } from '../services/dimePayClient.js'
import { handleDimeWebhookEvent } from '../services/dimePaymentService.js'

export async function handleDimeWebhook(req: Request, res: Response) {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from([])
  if (!rawBody.length) {
    return res.status(400).json({ error: 'Missing webhook body' })
  }
  if (rawBody.length > 262144) {
    return res.status(413).json({ error: 'Webhook body too large' })
  }
  if (!verifyDimeWebhookSignature(rawBody, req.headers['x-dime-signature'])) {
    return res.status(401).json({ error: 'Invalid signature' })
  }

  let event: {
    event_id?: string
    event_type?: string
    resource_id?: string
    payload?: Record<string, unknown>
  }
  try {
    event = JSON.parse(rawBody.toString('utf8')) as typeof event
  } catch {
    return res.status(400).json({ error: 'Invalid webhook payload' })
  }

  try {
    await handleDimeWebhookEvent(event)
    return res.status(200).json({ received: true })
  } catch {
    return res.status(500).json({ error: 'Webhook processing failed' })
  }
}
