import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { config, dimePaymentsConfigured, dimeWebhookUrl } from '../config.js'
import { db } from '../db/index.js'
import {
  dimeCardRequests,
  dimePaymentAttempts,
  dimeSavedCards,
  dimeWebhookEvents,
  packages,
  users,
  type UserRow,
} from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { computePaymentTotalWithDelivery } from './deliveryRequestService.js'
import { decryptSecret, encryptSecret } from './dimeCrypto.js'
import {
  DimePayError,
  dimeRequest,
  signDimePayload,
  type DimeCard,
  type DimeCardRequest,
  type DimeList,
  type DimeOrder,
  type DimeTransaction,
} from './dimePayClient.js'
import { sendCheckoutInvoiceEmail } from './emailService.js'
import { getCheckoutItems, recordPaymentCheckout } from './paymentService.js'

const MIN_JMD = 200
const OPEN_STATUSES = ['created', 'pending', 'unknown'] as const

type AttemptRow = typeof dimePaymentAttempts.$inferSelect
type SavedCardRow = typeof dimeSavedCards.$inferSelect
type CardRequestRow = typeof dimeCardRequests.$inferSelect

function money(value: unknown): number {
  return Math.round(parseFloat(String(value)) * 100) / 100
}

function samePackageSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false
  const a = [...left].sort()
  const b = [...right].sort()
  return a.every((id, i) => id === b[i])
}

function requireCustomer(user: UserRow) {
  if (user.role !== 'customer') throw new AppError('Customer account required.', 403)
}

/** Dime rejects IPv4-mapped addresses such as ::ffff:127.0.0.1. */
export function buyerIpAddress(raw: string | undefined): string {
  let ip = String(raw ?? '').trim()
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1)
  const zone = ip.indexOf('%')
  if (zone >= 0) ip = ip.slice(0, zone)
  if (ip.toLowerCase().startsWith('::ffff:')) ip = ip.slice(7)
  return ip || '127.0.0.1'
}

function requireConfigured() {
  if (!dimePaymentsConfigured()) {
    throw new AppError('Online card payments are not configured.', 503)
  }
}

export function dimePublicConfig() {
  return {
    enabled: dimePaymentsConfigured(),
    test: config.dimeTest,
    client_key: dimePaymentsConfigured() ? config.dimeClientKey : null,
    currency: 'JMD',
    sandbox_verification_hint: config.dimeTest ? 65 : null,
  }
}

function savedCardToDict(card: SavedCardRow) {
  return {
    id: card.id,
    brand: card.brand,
    last_four: card.lastFour,
    expiry: card.expiry,
    created_at: card.createdAt?.toISOString() ?? null,
  }
}

function attemptToDict(attempt: AttemptRow) {
  return {
    id: attempt.id,
    origin_id: attempt.originId,
    package_ids: attempt.packageIds,
    amount_jmd: money(attempt.amountJmd),
    currency: attempt.currency,
    status: attempt.status,
    checkout_id: attempt.checkoutId,
    error_code: attempt.errorCode,
    created_at: attempt.createdAt?.toISOString() ?? null,
    paid_at: attempt.paidAt?.toISOString() ?? null,
  }
}

async function loadAttemptForCustomer(customer: UserRow, attemptId: string): Promise<AttemptRow> {
  const [attempt] = await db
    .select()
    .from(dimePaymentAttempts)
    .where(and(eq(dimePaymentAttempts.id, attemptId), eq(dimePaymentAttempts.customerId, customer.id)))
    .limit(1)
  if (!attempt) throw new AppError('Payment attempt not found.', 404)
  return attempt
}

async function quotePackages(customer: UserRow, packageIds: unknown[]) {
  const totals = await computePaymentTotalWithDelivery(customer, packageIds)
  if (totals.total_jmd < MIN_JMD) {
    throw new AppError(`Online card payments require at least J$${MIN_JMD}.`)
  }
  const ids = [...new Set(packageIds.map((id) => String(id)))]
  return { totals, packageIds: ids }
}

async function findOpenAttempt(customer: UserRow, packageIds: string[], amount: number) {
  const rows = await db
    .select()
    .from(dimePaymentAttempts)
    .where(
      and(
        eq(dimePaymentAttempts.customerId, customer.id),
        inArray(dimePaymentAttempts.status, [...OPEN_STATUSES]),
      ),
    )
    .orderBy(desc(dimePaymentAttempts.createdAt))

  return (
    rows.find(
      (row) => samePackageSet(row.packageIds ?? [], packageIds) && money(row.amountJmd) === amount,
    ) ?? null
  )
}

async function lookupOrders(originId: string): Promise<DimeOrder[]> {
  const result = await dimeRequest<DimeList<DimeOrder>>(
    `/orders?origin_id=${encodeURIComponent(originId)}`,
  )
  return result.data ?? []
}

async function lookupTransactions(originId: string): Promise<DimeTransaction[]> {
  const result = await dimeRequest<DimeList<DimeTransaction>>(
    `/transactions?order_id=${encodeURIComponent(originId)}`,
  )
  return result.data ?? []
}

function completedOrder(orders: DimeOrder[], amount: number, currency: string): DimeOrder | null {
  return (
    orders.find(
      (order) =>
        String(order.status).toUpperCase() === 'COMPLETE' &&
        money(order.total) === amount &&
        String(order.currency || currency).toUpperCase() === currency,
    ) ?? null
  )
}

function completedTransaction(
  transactions: DimeTransaction[],
  amount: number,
  currency: string,
): DimeTransaction | null {
  return (
    transactions.find(
      (tx) =>
        String(tx.status).toUpperCase() === 'COMPLETE' &&
        money(tx.amount) === amount &&
        String(tx.currency || currency).toUpperCase() === currency,
    ) ?? null
  )
}

async function markAttempt(
  attempt: AttemptRow,
  patch: Partial<typeof dimePaymentAttempts.$inferInsert>,
): Promise<AttemptRow> {
  const [updated] = await db
    .update(dimePaymentAttempts)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(dimePaymentAttempts.id, attempt.id))
    .returning()
  return updated ?? attempt
}

async function fulfillPaidAttempt(
  customer: UserRow,
  attempt: AttemptRow,
  provider: { orderToken?: string | null; transactionToken?: string | null },
): Promise<AttemptRow> {
  if (attempt.status === 'paid' && attempt.checkoutId) return attempt

  const unpaidIds: string[] = []
  for (const packageId of attempt.packageIds ?? []) {
    const [pkg] = await db.select().from(packages).where(eq(packages.id, packageId)).limit(1)
    if (pkg && pkg.billingStatus !== 'paid') unpaidIds.push(packageId)
  }

  let checkoutId = attempt.checkoutId
  if (unpaidIds.length) {
    const checkout = await recordPaymentCheckout(customer, unpaidIds, {
      method: 'card',
      recordedBy: customer,
      reference: provider.transactionToken || attempt.originId,
      notes: 'Paid online with Dime Pay',
    })
    checkoutId = checkout.id
    const items = await getCheckoutItems(checkout.id)
    const pkgs = items.map((item) => item.pkg).filter(Boolean) as Array<typeof packages.$inferSelect>
    try {
      await sendCheckoutInvoiceEmail(customer, checkout, pkgs)
    } catch (err) {
      console.warn('Dime checkout invoice email failed:', err instanceof Error ? err.message : err)
    }
  }

  return markAttempt(attempt, {
    status: 'paid',
    checkoutId,
    providerOrderToken: provider.orderToken ?? attempt.providerOrderToken,
    providerTransactionToken: provider.transactionToken ?? attempt.providerTransactionToken,
    paidAt: new Date(),
    errorCode: null,
  })
}

export async function reconcileAttempt(customer: UserRow, attempt: AttemptRow): Promise<AttemptRow> {
  if (attempt.status === 'paid') return attempt
  const amount = money(attempt.amountJmd)
  const currency = attempt.currency || 'JMD'

  try {
    const [orders, transactions] = await Promise.all([
      lookupOrders(attempt.originId),
      lookupTransactions(attempt.originId),
    ])
    const order = completedOrder(orders, amount, currency)
    const tx = completedTransaction(transactions, amount, currency)
    if (order || tx) {
      return fulfillPaidAttempt(customer, attempt, {
        orderToken: order?.token ?? tx?.order?.token ?? null,
        transactionToken: tx?.token ?? null,
      })
    }
    if (orders.some((item) => String(item.status).toUpperCase() === 'PENDING')) {
      return markAttempt(attempt, { status: 'pending' })
    }
    if (
      orders.some((item) => ['FAILED', 'CANCELLED'].includes(String(item.status).toUpperCase())) ||
      transactions.some((item) => String(item.status).toUpperCase() === 'FAILED')
    ) {
      return markAttempt(attempt, { status: 'failed', errorCode: 'payment_failed' })
    }
    return attempt
  } catch (err) {
    if (err instanceof DimePayError && err.providerStatus && err.providerStatus >= 500) {
      return markAttempt(attempt, { status: 'unknown', errorCode: 'provider_unavailable' })
    }
    throw err
  }
}

function checkoutClaims(customer: UserRow, originId: string, amount: number, packageIds: string[]) {
  return {
    id: originId,
    currency: 'JMD',
    subtotal: amount,
    total: amount,
    tax: 0,
    email: customer.email,
    referenceTransactionId: originId,
    description: 'Package Boss package payment',
    items: packageIds.map((id) => ({
      name: 'Package charges',
      price: amount,
      quantity: 1,
      sku: id.slice(0, 40),
    })),
    webhookUrl: dimeWebhookUrl(),
    tokenize: false,
  }
}

export async function createCheckoutSession(customer: UserRow, packageIds: unknown[]) {
  requireCustomer(customer)
  requireConfigured()
  const { totals, packageIds: ids } = await quotePackages(customer, packageIds)

  let attempt = await findOpenAttempt(customer, ids, totals.total_jmd)
  if (attempt) {
    attempt = await reconcileAttempt(customer, attempt)
    if (attempt.status === 'paid') {
      return { attempt: attemptToDict(attempt), paid: true, checkout: null }
    }
    if (attempt.status === 'unknown') {
      throw new AppError('A previous payment is still being confirmed. Please wait before retrying.')
    }
    if (attempt.status === 'failed') {
      attempt = null
    }
  }

  if (!attempt) {
    const originId = randomUUID()
    const [created] = await db
      .insert(dimePaymentAttempts)
      .values({
        customerId: customer.id,
        originId,
        packageIds: ids,
        amountJmd: totals.total_jmd.toFixed(2),
        currency: 'JMD',
        status: 'pending',
      })
      .returning()
    attempt = created!
  }

  const claims = checkoutClaims(customer, attempt.originId, totals.total_jmd, ids)
  return {
    paid: false,
    attempt: attemptToDict(attempt),
    quote: totals,
    sdk: {
      client_id: config.dimeClientKey,
      order_id: attempt.originId,
      data: signDimePayload(claims),
      total: totals.total_jmd,
      currency: 'JMD',
      test: config.dimeTest,
    },
  }
}

export async function getAttemptStatus(customer: UserRow, attemptId: string) {
  requireCustomer(customer)
  const attempt = await reconcileAttempt(customer, await loadAttemptForCustomer(customer, attemptId))
  return { attempt: attemptToDict(attempt) }
}

export async function confirmAttempt(customer: UserRow, attemptId: string) {
  requireCustomer(customer)
  requireConfigured()
  const attempt = await reconcileAttempt(customer, await loadAttemptForCustomer(customer, attemptId))
  if (attempt.status !== 'paid') {
    throw new AppError('Payment is not confirmed yet. Please wait a moment and try again.')
  }
  return { attempt: attemptToDict(attempt) }
}

export async function listSavedCards(customer: UserRow) {
  requireCustomer(customer)
  const cards = await db
    .select()
    .from(dimeSavedCards)
    .where(and(eq(dimeSavedCards.customerId, customer.id), isNull(dimeSavedCards.disabledAt)))
    .orderBy(desc(dimeSavedCards.createdAt))
  return { cards: cards.map(savedCardToDict) }
}

async function persistVerifiedCard(customer: UserRow, request: CardRequestRow): Promise<SavedCardRow> {
  const stored = await dimeRequest<DimeCard>(`/cards/${encodeURIComponent(request.requestToken)}`)
  if (!stored.token) throw new AppError('Saved card could not be retrieved.')

  const existing = await db
    .select()
    .from(dimeSavedCards)
    .where(
      and(
        eq(dimeSavedCards.customerId, customer.id),
        eq(dimeSavedCards.cardRequestToken, request.requestToken),
      ),
    )
    .limit(1)
  if (existing[0] && !existing[0].disabledAt) {
    await db
      .update(dimeCardRequests)
      .set({ status: 'SUCCESS', savedCardId: existing[0].id, updatedAt: new Date() })
      .where(eq(dimeCardRequests.id, request.id))
    return existing[0]
  }

  const [card] = await db
    .insert(dimeSavedCards)
    .values({
      customerId: customer.id,
      cardRequestToken: request.requestToken,
      cardTokenEncrypted: encryptSecret(stored.token),
      brand: stored.card_scheme ?? null,
      lastFour: stored.last_four_digits ?? null,
      expiry: stored.card_expiry ?? null,
      consentAt: new Date(),
    })
    .returning()

  await db
    .update(dimeCardRequests)
    .set({ status: 'SUCCESS', savedCardId: card!.id, updatedAt: new Date() })
    .where(eq(dimeCardRequests.id, request.id))

  return card!
}

export async function startCardSetup(customer: UserRow, consent: unknown) {
  requireCustomer(customer)
  requireConfigured()
  if (consent !== true) {
    throw new AppError('Please confirm you want to save this card for future Package Boss payments.')
  }

  const referenceId = randomUUID()
  const created = await dimeRequest<DimeCardRequest>('/card-tokenization', {
    method: 'POST',
    body: {
      id: referenceId,
      currency: 'JMD',
      webhookUrl: dimeWebhookUrl(),
    },
  })
  if (!created.token) throw new AppError('Could not start card setup.')

  const [request] = await db
    .insert(dimeCardRequests)
    .values({
      customerId: customer.id,
      referenceId,
      requestToken: created.token,
      status: created.status || 'STARTED',
    })
    .returning()

  return {
    request_id: request!.id,
    card_request_token: created.token,
    client_id: config.dimeClientKey,
    test: config.dimeTest,
    status: created.status || 'STARTED',
  }
}

async function loadCardRequest(customer: UserRow, requestId: string): Promise<CardRequestRow> {
  const [request] = await db
    .select()
    .from(dimeCardRequests)
    .where(and(eq(dimeCardRequests.id, requestId), eq(dimeCardRequests.customerId, customer.id)))
    .limit(1)
  if (!request) throw new AppError('Card setup request not found.', 404)
  return request
}

export async function completeCardSetup(customer: UserRow, requestId: string) {
  requireCustomer(customer)
  requireConfigured()
  const request = await loadCardRequest(customer, requestId)
  const remote = await dimeRequest<DimeCardRequest>(
    `/card-tokenization/${encodeURIComponent(request.requestToken)}`,
  )
  await db
    .update(dimeCardRequests)
    .set({ status: remote.status, updatedAt: new Date() })
    .where(eq(dimeCardRequests.id, request.id))

  if (remote.status === 'SUCCESS') {
    const card = await persistVerifiedCard(customer, request)
    return { status: 'SUCCESS', card: savedCardToDict(card) }
  }
  if (remote.status === 'VERIFICATION') {
    return {
      status: 'VERIFICATION',
      last_four: remote.last_four_digits,
      brand: remote.card_scheme,
      sandbox_verification_hint: config.dimeTest ? 65 : null,
    }
  }
  if (remote.status === 'FAILED') {
    throw new AppError('Card setup failed. Please try again with a new card request.')
  }
  return { status: remote.status }
}

export async function verifyCardSetup(customer: UserRow, requestId: string, value: unknown) {
  requireCustomer(customer)
  requireConfigured()
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0) {
    throw new AppError('Enter the verification amount from the card statement.')
  }
  const request = await loadCardRequest(customer, requestId)
  try {
    await dimeRequest('/card-tokenization/verify', {
      method: 'PUT',
      body: { token: request.requestToken, value: amount },
    })
  } catch (err) {
    if (err instanceof DimePayError && err.status === 402) {
      throw new AppError('That verification amount did not match. Check the statement and try again.')
    }
    throw err
  }
  const card = await persistVerifiedCard(customer, request)
  return { status: 'SUCCESS', card: savedCardToDict(card) }
}

export async function disableSavedCard(customer: UserRow, cardId: string) {
  requireCustomer(customer)
  const [card] = await db
    .select()
    .from(dimeSavedCards)
    .where(and(eq(dimeSavedCards.id, cardId), eq(dimeSavedCards.customerId, customer.id)))
    .limit(1)
  if (!card || card.disabledAt) throw new AppError('Saved card not found.', 404)

  await db
    .update(dimeSavedCards)
    .set({ disabledAt: new Date() })
    .where(eq(dimeSavedCards.id, card.id))

  return { message: 'Saved card removed' }
}

export async function chargeSavedCard(
  customer: UserRow,
  opts: { packageIds: unknown[]; cardId: string; ipAddress: string },
) {
  requireCustomer(customer)
  requireConfigured()
  const { totals, packageIds } = await quotePackages(customer, opts.packageIds)

  const [card] = await db
    .select()
    .from(dimeSavedCards)
    .where(
      and(
        eq(dimeSavedCards.id, opts.cardId),
        eq(dimeSavedCards.customerId, customer.id),
        isNull(dimeSavedCards.disabledAt),
      ),
    )
    .limit(1)
  if (!card) throw new AppError('Saved card not found.', 404)

  let attempt = await findOpenAttempt(customer, packageIds, totals.total_jmd)
  if (attempt) {
    attempt = await reconcileAttempt(customer, attempt)
    if (attempt.status === 'paid') return { attempt: attemptToDict(attempt), paid: true }
    if (attempt.status === 'unknown' || attempt.status === 'pending') {
      const orders = await lookupOrders(attempt.originId)
      if (orders.length) {
        throw new AppError('A previous payment is still being confirmed. Please wait before retrying.')
      }
    }
  }

  const originId = randomUUID()
  const [created] = await db
    .insert(dimePaymentAttempts)
    .values({
      customerId: customer.id,
      originId,
      packageIds,
      amountJmd: totals.total_jmd.toFixed(2),
      currency: 'JMD',
      status: 'pending',
      savedCardId: card.id,
    })
    .returning()
  attempt = created!

  try {
    const sale = await dimeRequest<DimeTransaction>('/payments/sale', {
      method: 'POST',
      body: {
        token: decryptSecret(card.cardTokenEncrypted),
        id: originId,
        currency: 'JMD',
        subtotal: totals.total_jmd,
        total: totals.total_jmd,
        tax: 0,
        email: customer.email,
        ipAddress: buyerIpAddress(opts.ipAddress),
        referenceTransactionId: originId,
      },
    })

    if (String(sale.status).toUpperCase() !== 'COMPLETE' || money(sale.amount) !== totals.total_jmd) {
      await markAttempt(attempt, {
        status: 'unknown',
        providerTransactionToken: sale.token ?? null,
        errorCode: 'unexpected_sale_status',
      })
      throw new AppError('Payment result is uncertain. Please wait while we confirm it.')
    }

    const paid = await fulfillPaidAttempt(customer, attempt, {
      orderToken: sale.order?.token ?? null,
      transactionToken: sale.token ?? null,
    })
    return { attempt: attemptToDict(paid), paid: true }
  } catch (err) {
    if (err instanceof DimePayError && err.status === 402) {
      await markAttempt(attempt, { status: 'failed', errorCode: err.providerCode || 'card_declined' })
      throw err
    }
    if (err instanceof DimePayError) {
      const uncertain = !err.providerStatus || err.providerStatus >= 500
      await markAttempt(attempt, {
        status: uncertain ? 'unknown' : 'failed',
        errorCode: err.providerCode || 'provider_error',
      })
    }
    throw err
  }
}

export async function handleDimeWebhookEvent(event: {
  event_id?: string
  event_type?: string
  resource_id?: string
  payload?: Record<string, unknown>
}) {
  const eventId = String(event.event_id || '')
  const eventType = String(event.event_type || '')
  if (!eventId || !eventType) throw new AppError('Invalid webhook event.', 400)

  const [existing] = await db
    .select()
    .from(dimeWebhookEvents)
    .where(eq(dimeWebhookEvents.eventId, eventId))
    .limit(1)
  if (existing?.processedAt) return { duplicate: true }

  const resourceId =
    typeof event.resource_id === 'string' && event.resource_id.trim()
      ? event.resource_id.trim().slice(0, 80)
      : existing?.resourceId ?? null

  if (!existing) {
    await db.insert(dimeWebhookEvents).values({ eventId, eventType, resourceId })
  } else if (resourceId && resourceId !== existing.resourceId) {
    await db
      .update(dimeWebhookEvents)
      .set({ resourceId })
      .where(eq(dimeWebhookEvents.eventId, eventId))
  }

  try {
    if (eventType === 'payment.succeeded' || eventType === 'payment.failed') {
      const transaction = (event.payload?.transaction ?? event.payload) as DimeTransaction | undefined
      const originId =
        (typeof event.payload?.origin_id === 'string' && event.payload.origin_id) ||
        (typeof (transaction as { origin_id?: string } | undefined)?.origin_id === 'string'
          ? (transaction as { origin_id?: string }).origin_id
          : null)
      if (originId) {
        const [attempt] = await db
          .select()
          .from(dimePaymentAttempts)
          .where(eq(dimePaymentAttempts.originId, originId))
          .limit(1)
        if (attempt) {
          const [customer] = await db.select().from(users).where(eq(users.id, attempt.customerId)).limit(1)
          if (customer) await reconcileAttempt(customer, attempt)
        }
      } else if (event.resource_id) {
        const tx = await dimeRequest<DimeTransaction>(
          `/transactions/${encodeURIComponent(event.resource_id)}`,
        )
        const txOrigin =
          typeof (tx as { origin_id?: string }).origin_id === 'string'
            ? (tx as { origin_id?: string }).origin_id
            : null
        if (txOrigin) {
          const [attempt] = await db
            .select()
            .from(dimePaymentAttempts)
            .where(eq(dimePaymentAttempts.originId, txOrigin))
            .limit(1)
          if (attempt) {
            const [customer] = await db.select().from(users).where(eq(users.id, attempt.customerId)).limit(1)
            if (customer) await reconcileAttempt(customer, attempt)
          }
        }
      }
    }

    if (eventType.startsWith('card_request.') && event.resource_id) {
      const [request] = await db
        .select()
        .from(dimeCardRequests)
        .where(eq(dimeCardRequests.requestToken, event.resource_id))
        .limit(1)
      if (request) {
        const [customer] = await db.select().from(users).where(eq(users.id, request.customerId)).limit(1)
        if (customer) {
          try {
            await completeCardSetup(customer, request.id)
          } catch {
            // Verification may still be pending; the customer flow handles that.
          }
        }
      }
    }

    await db
      .update(dimeWebhookEvents)
      .set({ processedAt: new Date(), lastError: null })
      .where(eq(dimeWebhookEvents.eventId, eventId))
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Webhook processing failed'
    await db
      .update(dimeWebhookEvents)
      .set({ lastError: message.slice(0, 500) })
      .where(eq(dimeWebhookEvents.eventId, eventId))
    console.warn('Dime webhook processing failed:', message)
    throw err
  }

  return { duplicate: false }
}
