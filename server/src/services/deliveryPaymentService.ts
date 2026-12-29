import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  courierOrgs,
  courierPayoutLedger,
  deliveries,
  deliveryFeeRules,
  deliveryPaymentAttempts,
  dimeSavedCards,
  type UserRow,
} from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { dimePaymentsConfigured } from '../config.js'
import { decryptSecret } from './dimeCrypto.js'
import { DimePayError, dimeRequest, type DimeTransaction } from './dimePayClient.js'
import { buyerIpAddress } from './dimePaymentService.js'
import { recordNotification } from './commerceService.js'

function moneyFromCents(cents: number) {
  return Math.round(cents) / 100
}

async function loadAttempt(deliveryId: string) {
  const [attempt] = await db
    .select()
    .from(deliveryPaymentAttempts)
    .where(eq(deliveryPaymentAttempts.deliveryId, deliveryId))
    .orderBy(desc(deliveryPaymentAttempts.createdAt))
    .limit(1)
  return attempt ?? null
}

export async function authorizeDeliveryHold(opts: {
  customer: UserRow
  deliveryId: string
  amountCents: number
  savedCardId?: string
  ipAddress?: string
}) {
  if (!dimePaymentsConfigured()) throw new AppError('Online card payments are not configured.', 503)
  if (!opts.savedCardId) throw new AppError('Choose a saved card to authorize this delivery.')
  const [card] = await db
    .select()
    .from(dimeSavedCards)
    .where(and(eq(dimeSavedCards.id, opts.savedCardId), eq(dimeSavedCards.customerId, opts.customer.id)))
    .limit(1)
  if (!card || card.disabledAt) throw new AppError('Saved card not found.', 404)

  const originId = randomUUID()
  const [attempt] = await db
    .insert(deliveryPaymentAttempts)
    .values({
      deliveryId: opts.deliveryId,
      customerId: opts.customer.id,
      originId,
      amountCents: opts.amountCents,
      status: 'pending',
      savedCardId: card.id,
    })
    .returning()

  try {
    const auth = await dimeRequest<DimeTransaction>('/payments/auth', {
      method: 'POST',
      body: {
        token: decryptSecret(card.cardTokenEncrypted),
        id: originId,
        currency: 'JMD',
        subtotal: moneyFromCents(opts.amountCents),
        total: moneyFromCents(opts.amountCents),
        tax: 0,
        email: opts.customer.email,
        ipAddress: buyerIpAddress(opts.ipAddress),
        referenceTransactionId: originId,
      },
    })
    const status = String(auth.status ?? auth.order?.status ?? '').toUpperCase()
    if (!['AUTHORIZED', 'AUTHORISED', 'COMPLETE', 'PENDING', 'SUCCESS'].includes(status) || !auth.token) {
      console.warn('Dime Pay auth returned an unexpected status', {
        status: auth.status ?? null,
        orderStatus: auth.order?.status ?? null,
        hasToken: Boolean(auth.token),
      })
      await db
        .update(deliveryPaymentAttempts)
        .set({ status: 'failed', errorCode: 'unexpected_auth_status', updatedAt: new Date() })
        .where(eq(deliveryPaymentAttempts.id, attempt!.id))
      throw new AppError('The card hold could not be authorized.')
    }
    await db
      .update(deliveryPaymentAttempts)
      .set({
        status: 'authorized',
        providerTransactionToken: auth.token,
        providerOrderToken: auth.order?.token ?? null,
        authorizedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(deliveryPaymentAttempts.id, attempt!.id))
    return { attempt_id: attempt!.id, status: 'authorized', transaction_token: auth.token }
  } catch (err) {
    if (err instanceof AppError) throw err
    if (err instanceof DimePayError && err.status === 402) {
      await db
        .update(deliveryPaymentAttempts)
        .set({ status: 'failed', errorCode: err.providerCode || 'card_declined', updatedAt: new Date() })
        .where(eq(deliveryPaymentAttempts.id, attempt!.id))
      throw err
    }
    await db
      .update(deliveryPaymentAttempts)
      .set({ status: 'unknown', errorCode: 'provider_error', updatedAt: new Date() })
      .where(eq(deliveryPaymentAttempts.id, attempt!.id))
    throw new AppError('Payment result is uncertain. Please wait while we confirm it.', 502)
  }
}

export async function captureDeliveryPayment(deliveryId: string, amountCents?: number) {
  const attempt = await loadAttempt(deliveryId)
  if (!attempt?.providerTransactionToken) throw new AppError('No authorization hold found for this delivery.')
  if (attempt.status === 'captured') return attempt
  const captureAmount = amountCents ?? attempt.amountCents
  const body: Record<string, unknown> = { transaction_id: attempt.providerTransactionToken }
  if (captureAmount < attempt.amountCents) body.amount = moneyFromCents(captureAmount)
  try {
    await dimeRequest('/payments/capture', { method: 'PUT', body })
  } catch (err) {
    if (captureAmount < attempt.amountCents) {
      await dimeRequest('/payments/capture', {
        method: 'PUT',
        body: { transaction_id: attempt.providerTransactionToken },
      })
    } else {
      throw err
    }
  }
  const [updated] = await db
    .update(deliveryPaymentAttempts)
    .set({
      status: 'captured',
      capturedCents: captureAmount,
      capturedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(deliveryPaymentAttempts.id, attempt.id))
    .returning()
  return updated!
}

export async function voidDeliveryPayment(deliveryId: string) {
  const attempt = await loadAttempt(deliveryId)
  if (!attempt?.providerTransactionToken) return null
  if (attempt.status === 'captured') throw new AppError('Captured payments cannot be voided.')
  await dimeRequest('/payments/void', {
    method: 'PUT',
    body: { transaction_id: attempt.providerTransactionToken },
  })
  await db
    .update(deliveryPaymentAttempts)
    .set({ status: 'voided', updatedAt: new Date() })
    .where(eq(deliveryPaymentAttempts.id, attempt.id))
  return attempt
}

export async function settleCourierPayout(deliveryId: string) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job?.assignedOrgId) return null
  const [org] = await db.select().from(courierOrgs).where(eq(courierOrgs.id, job.assignedOrgId)).limit(1)
  if (!org || org.orgType === 'internal') return null
  const [existing] = await db
    .select()
    .from(courierPayoutLedger)
    .where(eq(courierPayoutLedger.deliveryId, deliveryId))
    .limit(1)
  if (existing) return existing
  const [rule] = await db
    .select()
    .from(deliveryFeeRules)
    .where(eq(deliveryFeeRules.vehicleTier, job.recommendedVehicle))
    .limit(1)
  const gross = job.finalAmountCents ?? job.estimatedAmountCents
  const feeBps = rule?.platformFeeBps ?? 1500
  const platform = Math.round((gross * feeBps) / 10000)
  const [row] = await db
    .insert(courierPayoutLedger)
    .values({
      orgId: org.id,
      deliveryId,
      grossCents: gross,
      platformFeeCents: platform,
      netCents: gross - platform,
      status: 'pending',
    })
    .returning()
  return row
}

export async function adjustDeliveryCost(opts: {
  deliveryId: string
  amountCents: number
  reason: string
  admin: UserRow
}) {
  if (!opts.reason.trim()) throw new AppError('Enter an adjustment reason.')
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, opts.deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  const allowed = ['pending_dispatch', 'assigned', 'en_route_pickup', 'picked_up', 'in_progress', 'en_route_dropoff', 'delivered_pending_capture']
  if (!allowed.includes(job.status)) throw new AppError('This delivery can no longer be re-priced.')
  if (!Number.isInteger(opts.amountCents) || opts.amountCents < 0) throw new AppError('Enter a valid amount.')
  await db
    .update(deliveries)
    .set({
      finalAmountCents: opts.amountCents,
      adminAdjustedBy: opts.admin.id,
      adminAdjustmentReason: opts.reason.trim(),
      adjustedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(deliveries.id, job.id))
  await recordNotification(
    job.customerId,
    'Delivery cost updated',
    `${job.reference} was adjusted to J$${(opts.amountCents / 100).toFixed(0)}. ${opts.reason.trim()}`,
    'delivery_adjustment',
  )
  const [updated] = await db.select().from(deliveries).where(eq(deliveries.id, job.id)).limit(1)
  return updated!
}

export async function captureAfterAdjustment(deliveryId: string) {
  const [job] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
  if (!job) throw new AppError('Delivery not found.', 404)
  const finalCents = job.finalAmountCents ?? job.estimatedAmountCents
  if (finalCents <= job.authorizedAmountCents) {
    await captureDeliveryPayment(deliveryId, finalCents)
    return { mode: 'partial_or_full', captured_cents: finalCents }
  }
  await captureDeliveryPayment(deliveryId, job.authorizedAmountCents)
  const balanceCents = finalCents - job.authorizedAmountCents
  await db.insert(deliveryPaymentAttempts).values({
    deliveryId: job.id,
    customerId: job.customerId,
    originId: randomUUID(),
    amountCents: balanceCents,
    status: 'balance_due',
    savedCardId: (await loadAttempt(deliveryId))?.savedCardId ?? null,
  })
  await recordNotification(
    job.customerId,
    'Balance due on delivery',
    `${job.reference} final cost is J$${(finalCents / 100).toFixed(0)}. The original hold was captured and the remaining balance is due.`,
    'delivery_balance',
  )
  return {
    mode: 'hold_plus_balance',
    captured_cents: job.authorizedAmountCents,
    balance_cents: balanceCents,
  }
}
