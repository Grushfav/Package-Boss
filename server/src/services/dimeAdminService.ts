import { and, count, desc, eq, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { db } from '../db/index.js'
import {
  dimeCardRequests,
  dimePaymentAttempts,
  dimeRefunds,
  dimeSavedCards,
  dimeWebhookEvents,
  packages,
  paymentCheckouts,
  users,
  type UserRow,
} from '../db/schema/index.js'
import { AppError } from '../lib/errors.js'
import { userFullName } from '../lib/user.js'
import { logEntityAction } from './auditService.js'
import { completeCardSetup, reconcileAttempt } from './dimePaymentService.js'
import { DimePayError, dimeRequest, type DimeTransaction } from './dimePayClient.js'

type AttemptRow = typeof dimePaymentAttempts.$inferSelect
type RefundRow = typeof dimeRefunds.$inferSelect

const OPEN_ATTEMPT_STATUSES = ['created', 'pending', 'unknown'] as const
const RECONCILE_STATUSES = ['pending', 'unknown'] as const
const OPEN_REFUND_STATUSES = ['pending', 'unknown'] as const

function money(value: unknown): number {
  return Math.round(parseFloat(String(value ?? 0)) * 100) / 100
}

function iso(value: Date | null | undefined): string | null {
  return value?.toISOString() ?? null
}

function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

async function loadAttempt(attemptId: string): Promise<AttemptRow> {
  const [attempt] = await db
    .select()
    .from(dimePaymentAttempts)
    .where(eq(dimePaymentAttempts.id, attemptId))
    .limit(1)
  if (!attempt) throw new AppError('Payment attempt not found.', 404)
  return attempt
}

async function loadCustomer(customerId: string): Promise<UserRow> {
  const [customer] = await db.select().from(users).where(eq(users.id, customerId)).limit(1)
  if (!customer) throw new AppError('Customer not found.', 404)
  return customer
}

async function searchCustomerIds(query: string): Promise<string[]> {
  const pattern = `%${query}%`
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      or(
        ilike(users.shippingId, pattern),
        ilike(users.firstName, pattern),
        ilike(users.lastName, pattern),
        ilike(users.email, pattern),
        sql`concat(${users.firstName}, ' ', ${users.lastName}) ilike ${pattern}`,
      ),
    )
  return rows.map((row) => row.id)
}

async function refundTotals(attemptId: string) {
  const rows = await db.select().from(dimeRefunds).where(eq(dimeRefunds.attemptId, attemptId))
  let succeeded = 0
  let reserved = 0
  for (const row of rows) {
    const amount = money(row.amountJmd)
    if (row.status === 'succeeded') succeeded += amount
    if (OPEN_REFUND_STATUSES.includes(row.status as (typeof OPEN_REFUND_STATUSES)[number])) {
      reserved += amount
    }
  }
  return {
    rows,
    succeeded: money(succeeded),
    reserved: money(reserved),
  }
}

function refundToDict(row: RefundRow) {
  return {
    id: row.id,
    attempt_id: row.attemptId,
    amount_jmd: money(row.amountJmd),
    reason: row.reason,
    status: row.status,
    provider_refund_token: row.providerRefundToken,
    error_code: row.errorCode,
    created_at: iso(row.createdAt),
    completed_at: iso(row.completedAt),
  }
}

async function serializeAttempts(rows: AttemptRow[]) {
  const customerIds = [...new Set(rows.map((row) => row.customerId))]
  const checkoutIds = [...new Set(rows.map((row) => row.checkoutId).filter((id): id is string => Boolean(id)))]
  const cardIds = [...new Set(rows.map((row) => row.savedCardId).filter((id): id is string => Boolean(id)))]
  const packageIds = [...new Set(rows.flatMap((row) => row.packageIds ?? []))]

  const [customerRows, checkoutRows, cardRows, packageRows, refundRows] = await Promise.all([
    customerIds.length ? db.select().from(users).where(inArray(users.id, customerIds)) : Promise.resolve([]),
    checkoutIds.length
      ? db.select().from(paymentCheckouts).where(inArray(paymentCheckouts.id, checkoutIds))
      : Promise.resolve([]),
    cardIds.length
      ? db.select().from(dimeSavedCards).where(inArray(dimeSavedCards.id, cardIds))
      : Promise.resolve([]),
    packageIds.length ? db.select().from(packages).where(inArray(packages.id, packageIds)) : Promise.resolve([]),
    rows.length
      ? db
          .select()
          .from(dimeRefunds)
          .where(
            inArray(
              dimeRefunds.attemptId,
              rows.map((row) => row.id),
            ),
          )
      : Promise.resolve([]),
  ])

  const customerById = new Map(customerRows.map((row) => [row.id, row]))
  const checkoutById = new Map(checkoutRows.map((row) => [row.id, row]))
  const cardById = new Map(cardRows.map((row) => [row.id, row]))
  const packageById = new Map(packageRows.map((row) => [row.id, row]))
  const refundsByAttempt = new Map<string, RefundRow[]>()
  for (const refund of refundRows) {
    const list = refundsByAttempt.get(refund.attemptId) ?? []
    list.push(refund)
    refundsByAttempt.set(refund.attemptId, list)
  }

  return rows.map((attempt) => {
    const customer = customerById.get(attempt.customerId)
    const checkout = attempt.checkoutId ? checkoutById.get(attempt.checkoutId) : null
    const card = attempt.savedCardId ? cardById.get(attempt.savedCardId) : null
    const refunds = refundsByAttempt.get(attempt.id) ?? []
    const refunded = money(
      refunds.filter((item) => item.status === 'succeeded').reduce((sum, item) => sum + money(item.amountJmd), 0),
    )
    const reserved = money(
      refunds
        .filter((item) => OPEN_REFUND_STATUSES.includes(item.status as (typeof OPEN_REFUND_STATUSES)[number]))
        .reduce((sum, item) => sum + money(item.amountJmd), 0),
    )
    const amount = money(attempt.amountJmd)
    return {
      id: attempt.id,
      customer_id: attempt.customerId,
      customer_name: customer ? userFullName(customer) : null,
      shipping_id: customer?.shippingId ?? null,
      customer_email: customer?.email ?? null,
      origin_id: attempt.originId,
      package_ids: attempt.packageIds ?? [],
      packages: (attempt.packageIds ?? []).map((id) => {
        const pkg = packageById.get(id)
        return {
          id,
          tracking_number: pkg?.trackingNumber ?? null,
          status: pkg?.status ?? null,
          billing_status: pkg?.billingStatus ?? null,
        }
      }),
      amount_jmd: amount,
      currency: attempt.currency,
      status: attempt.status,
      provider_order_token: attempt.providerOrderToken,
      provider_transaction_token: attempt.providerTransactionToken,
      checkout_id: attempt.checkoutId,
      invoice_number: checkout?.invoiceNumber ?? null,
      saved_card: card
        ? {
            id: card.id,
            brand: card.brand,
            last_four: card.lastFour,
            expiry: card.expiry,
          }
        : null,
      error_code: attempt.errorCode,
      refunded_jmd: refunded,
      remaining_refundable_jmd: money(Math.max(0, amount - refunded - reserved)),
      refunds: refunds
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(refundToDict),
      created_at: iso(attempt.createdAt),
      updated_at: iso(attempt.updatedAt),
      paid_at: iso(attempt.paidAt),
    }
  })
}

export async function getDimeAdminSummary() {
  const todayStart = startOfUtcDay()
  const [paidToday] = await db
    .select({ value: count() })
    .from(dimePaymentAttempts)
    .where(and(eq(dimePaymentAttempts.status, 'paid'), gte(dimePaymentAttempts.paidAt, todayStart)))
  const [failedToday] = await db
    .select({ value: count() })
    .from(dimePaymentAttempts)
    .where(and(eq(dimePaymentAttempts.status, 'failed'), gte(dimePaymentAttempts.updatedAt, todayStart)))
  const [openAttempts] = await db
    .select({ value: count() })
    .from(dimePaymentAttempts)
    .where(inArray(dimePaymentAttempts.status, [...OPEN_ATTEMPT_STATUSES]))
  const [unprocessedWebhooks] = await db
    .select({ value: count() })
    .from(dimeWebhookEvents)
    .where(sql`${dimeWebhookEvents.processedAt} is null`)
  const [openRefunds] = await db
    .select({ value: count() })
    .from(dimeRefunds)
    .where(inArray(dimeRefunds.status, [...OPEN_REFUND_STATUSES]))

  return {
    paid_today: paidToday?.value ?? 0,
    failed_today: failedToday?.value ?? 0,
    open_attempts: openAttempts?.value ?? 0,
    unprocessed_webhooks: unprocessedWebhooks?.value ?? 0,
    open_refunds: openRefunds?.value ?? 0,
  }
}

export async function listAdminDimeAttempts(opts: {
  dateFrom?: Date | null
  dateTo?: Date | null
  status?: string | null
  query?: string | null
  limit?: number
  offset?: number
}) {
  const limit = opts.limit ?? 25
  const offset = opts.offset ?? 0
  const filters = []
  if (opts.dateFrom) filters.push(gte(dimePaymentAttempts.createdAt, opts.dateFrom))
  if (opts.dateTo) filters.push(lt(dimePaymentAttempts.createdAt, opts.dateTo))
  if (opts.status) filters.push(eq(dimePaymentAttempts.status, opts.status))

  const needle = (opts.query || '').trim()
  if (needle) {
    const pattern = `%${needle}%`
    const customerIds = await searchCustomerIds(needle)
    const checkoutRows = await db
      .select({ id: paymentCheckouts.id })
      .from(paymentCheckouts)
      .where(ilike(paymentCheckouts.invoiceNumber, pattern))
    const checkoutIds = checkoutRows.map((row) => row.id)
    const trackingRows = await db
      .select({ id: packages.id })
      .from(packages)
      .where(ilike(packages.trackingNumber, pattern))
    const trackingPackageIds = trackingRows.map((row) => row.id)

    const queryFilters = [
      ilike(dimePaymentAttempts.originId, pattern),
      ilike(dimePaymentAttempts.providerOrderToken, pattern),
      ilike(dimePaymentAttempts.providerTransactionToken, pattern),
    ]
    if (customerIds.length) queryFilters.push(inArray(dimePaymentAttempts.customerId, customerIds))
    if (checkoutIds.length) queryFilters.push(inArray(dimePaymentAttempts.checkoutId, checkoutIds))
    if (trackingPackageIds.length) {
      queryFilters.push(
        sql`exists (
          select 1
          from json_array_elements_text(${dimePaymentAttempts.packageIds}) as pkg(id)
          where pkg.id in (${sql.join(
            trackingPackageIds.map((id) => sql`${id}`),
            sql`, `,
          )})
        )`,
      )
    }
    filters.push(or(...queryFilters)!)
  }

  const whereClause = filters.length ? and(...filters) : undefined
  const [agg] = await db.select({ value: count() }).from(dimePaymentAttempts).where(whereClause)
  const rows = await db
    .select()
    .from(dimePaymentAttempts)
    .where(whereClause)
    .orderBy(desc(dimePaymentAttempts.createdAt), desc(dimePaymentAttempts.id))
    .limit(limit)
    .offset(offset)

  return {
    attempts: await serializeAttempts(rows),
    total: agg?.value ?? 0,
    limit,
    offset,
  }
}

export async function getAdminDimeAttempt(attemptId: string) {
  const attempt = await loadAttempt(attemptId)
  const [serialized] = await serializeAttempts([attempt])
  return { attempt: serialized }
}

export async function reconcileAdminDimeAttempt(attemptId: string, admin: UserRow) {
  const attempt = await loadAttempt(attemptId)
  if (!RECONCILE_STATUSES.includes(attempt.status as (typeof RECONCILE_STATUSES)[number])) {
    throw new AppError('Only pending or unknown payments can be reconciled.')
  }
  const customer = await loadCustomer(attempt.customerId)
  const updated = await reconcileAttempt(customer, attempt)
  await logEntityAction(
    admin,
    'dime.payment.reconciled',
    'dime_attempt',
    attempt.id,
    `Reconciled Dime payment ${attempt.originId}`,
    { status: updated.status, origin_id: attempt.originId },
  )
  const [serialized] = await serializeAttempts([updated])
  return { attempt: serialized }
}

async function applyFullRefundBilling(attempt: AttemptRow) {
  const packageIds = attempt.packageIds ?? []
  if (!packageIds.length) return
  const rows = await db.select().from(packages).where(inArray(packages.id, packageIds))
  for (const pkg of rows) {
    if (pkg.status === 'ready_for_pickup' && pkg.billingStatus === 'paid') {
      await db
        .update(packages)
        .set({ billingStatus: 'ready', updatedAt: sql`now()` })
        .where(eq(packages.id, pkg.id))
    }
  }
}

async function markRefund(refund: RefundRow, patch: Partial<typeof dimeRefunds.$inferInsert>) {
  const [updated] = await db
    .update(dimeRefunds)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(dimeRefunds.id, refund.id))
    .returning()
  return updated ?? refund
}

export async function refundAdminDimeAttempt(
  attemptId: string,
  admin: UserRow,
  input: { amount?: unknown; reason?: unknown },
) {
  const attempt = await loadAttempt(attemptId)
  if (attempt.status !== 'paid') {
    throw new AppError('Only paid Dime payments can be refunded.')
  }
  if (!attempt.providerTransactionToken) {
    throw new AppError('This payment has no Dime transaction token to refund.')
  }

  const reason = String(input.reason ?? '').trim()
  if (reason.length < 3) throw new AppError('Enter a refund reason.')

  const totals = await refundTotals(attempt.id)
  if (totals.rows.some((row) => OPEN_REFUND_STATUSES.includes(row.status as (typeof OPEN_REFUND_STATUSES)[number]))) {
    throw new AppError('A previous refund is still being confirmed. Reconcile it before refunding again.')
  }

  const remaining = money(money(attempt.amountJmd) - totals.succeeded)
  if (remaining <= 0) throw new AppError('This payment has already been fully refunded.')

  const amount = input.amount == null || input.amount === '' ? remaining : money(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError('Enter a refund amount greater than zero.')
  if (amount > remaining) throw new AppError('Refund amount cannot exceed the remaining refundable balance.')

  const [created] = await db
    .insert(dimeRefunds)
    .values({
      id: randomUUID(),
      attemptId: attempt.id,
      amountJmd: amount.toFixed(2),
      reason: reason.slice(0, 500),
      status: 'pending',
      actorId: admin.id,
    })
    .returning()

  try {
    const body: { transaction_id: string; amount?: number } = {
      transaction_id: attempt.providerTransactionToken,
    }
    if (amount < remaining) body.amount = amount
    const result = await dimeRequest<DimeTransaction>('/payments/refund', {
      method: 'PUT',
      body,
    })
    const status = String(result.status || '').toUpperCase()
    if (status !== 'REFUND' && status !== 'PARTIAL_REFUND') {
      const updated = await markRefund(created!, {
        status: 'unknown',
        errorCode: 'unexpected_refund_status',
        providerRefundToken: result.token ?? null,
      })
      throw new AppError('Refund result is uncertain. Reconcile it before trying again.', 502)
    }
    const succeeded = await markRefund(created!, {
      status: 'succeeded',
      providerRefundToken: result.token ?? null,
      errorCode: null,
      completedAt: new Date(),
    })
    const refundedNow = money(totals.succeeded + amount)
    if (refundedNow >= money(attempt.amountJmd)) {
      await applyFullRefundBilling(attempt)
    }
    await logEntityAction(
      admin,
      'dime.refund.created',
      'dime_attempt',
      attempt.id,
      `Refunded J$${amount.toFixed(2)} for Dime payment ${attempt.originId}`,
      {
        refund_id: succeeded.id,
        amount_jmd: amount,
        reason,
        provider_refund_token: succeeded.providerRefundToken,
      },
    )
    const [serialized] = await serializeAttempts([attempt])
    return { attempt: serialized, refund: refundToDict(succeeded) }
  } catch (err) {
    if (err instanceof AppError && !(err instanceof DimePayError)) throw err
    const uncertain =
      err instanceof DimePayError &&
      (!err.providerStatus || err.providerStatus >= 500 || err.status === 502)
    await markRefund(created!, {
      status: uncertain ? 'unknown' : 'failed',
      errorCode: err instanceof DimePayError ? err.providerCode || 'refund_failed' : 'refund_failed',
    })
    if (uncertain) {
      throw new AppError('Refund result is uncertain. Reconcile it before trying again.', 502)
    }
    throw err instanceof AppError ? err : new AppError('The refund could not be completed.')
  }
}

export async function reconcileAdminDimeRefund(refundId: string, admin: UserRow) {
  const [refund] = await db.select().from(dimeRefunds).where(eq(dimeRefunds.id, refundId)).limit(1)
  if (!refund) throw new AppError('Refund not found.', 404)
  if (!OPEN_REFUND_STATUSES.includes(refund.status as (typeof OPEN_REFUND_STATUSES)[number])) {
    throw new AppError('Only pending or unknown refunds can be reconciled.')
  }
  const attempt = await loadAttempt(refund.attemptId)

  try {
    let remote: DimeTransaction | null = null
    if (refund.providerRefundToken) {
      remote = await dimeRequest<DimeTransaction>(
        `/transactions/${encodeURIComponent(refund.providerRefundToken)}`,
      )
    } else if (attempt.providerTransactionToken) {
      const original = await dimeRequest<DimeTransaction>(
        `/transactions/${encodeURIComponent(attempt.providerTransactionToken)}`,
      )
      if (original.refunded && money(refund.amountJmd) === money(attempt.amountJmd)) {
        remote = { status: 'REFUND', token: refund.providerRefundToken ?? undefined }
      }
    }

    const status = String(remote?.status || '').toUpperCase()
    if (status === 'REFUND' || status === 'PARTIAL_REFUND') {
      const succeeded = await markRefund(refund, {
        status: 'succeeded',
        providerRefundToken: remote?.token ?? refund.providerRefundToken,
        errorCode: null,
        completedAt: new Date(),
      })
      const totals = await refundTotals(attempt.id)
      if (totals.succeeded >= money(attempt.amountJmd)) {
        await applyFullRefundBilling(attempt)
      }
      await logEntityAction(
        admin,
        'dime.refund.reconciled',
        'dime_attempt',
        attempt.id,
        `Reconciled Dime refund for ${attempt.originId}`,
        { refund_id: succeeded.id, status: succeeded.status },
      )
      const [serialized] = await serializeAttempts([attempt])
      return { attempt: serialized, refund: refundToDict(succeeded) }
    }

    if (status === 'FAILED') {
      const failed = await markRefund(refund, { status: 'failed', errorCode: 'refund_failed' })
      const [serialized] = await serializeAttempts([attempt])
      return { attempt: serialized, refund: refundToDict(failed) }
    }

    throw new AppError('Refund is still unconfirmed. Try again after Dime updates the transaction.')
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError('Refund result is still uncertain. Try reconciling again.', 502)
  }
}

export async function listAdminDimeCards(opts: {
  query?: string | null
  includeDisabled?: boolean
  limit?: number
  offset?: number
}) {
  const limit = opts.limit ?? 25
  const offset = opts.offset ?? 0
  const filters = []
  if (!opts.includeDisabled) filters.push(sql`${dimeSavedCards.disabledAt} is null`)

  const needle = (opts.query || '').trim()
  if (needle) {
    const pattern = `%${needle}%`
    const customerIds = await searchCustomerIds(needle)
    const queryFilters = [
      ilike(dimeSavedCards.brand, pattern),
      ilike(dimeSavedCards.lastFour, pattern),
    ]
    if (customerIds.length) queryFilters.push(inArray(dimeSavedCards.customerId, customerIds))
    filters.push(or(...queryFilters)!)
  }

  const whereClause = filters.length ? and(...filters) : undefined
  const [agg] = await db.select({ value: count() }).from(dimeSavedCards).where(whereClause)
  const rows = await db
    .select()
    .from(dimeSavedCards)
    .where(whereClause)
    .orderBy(desc(dimeSavedCards.createdAt), desc(dimeSavedCards.id))
    .limit(limit)
    .offset(offset)

  const customerIds = [...new Set(rows.map((row) => row.customerId))]
  const customerRows = customerIds.length
    ? await db.select().from(users).where(inArray(users.id, customerIds))
    : []
  const customerById = new Map(customerRows.map((row) => [row.id, row]))

  return {
    cards: rows.map((card) => {
      const customer = customerById.get(card.customerId)
      return {
        id: card.id,
        customer_id: card.customerId,
        customer_name: customer ? userFullName(customer) : null,
        shipping_id: customer?.shippingId ?? null,
        brand: card.brand,
        last_four: card.lastFour,
        expiry: card.expiry,
        consent_at: iso(card.consentAt),
        disabled_at: iso(card.disabledAt),
        created_at: iso(card.createdAt),
        active: !card.disabledAt,
      }
    }),
    total: agg?.value ?? 0,
    limit,
    offset,
  }
}

export async function disableAdminDimeCard(cardId: string, admin: UserRow) {
  const [card] = await db.select().from(dimeSavedCards).where(eq(dimeSavedCards.id, cardId)).limit(1)
  if (!card) throw new AppError('Saved card not found.', 404)
  if (!card.disabledAt) {
    await db.update(dimeSavedCards).set({ disabledAt: new Date() }).where(eq(dimeSavedCards.id, card.id))
    await logEntityAction(
      admin,
      'dime.card.disabled',
      'dime_card',
      card.id,
      `Disabled saved card ···· ${card.lastFour || '****'}`,
      { customer_id: card.customerId, last_four: card.lastFour },
    )
  }
  const [updated] = await db.select().from(dimeSavedCards).where(eq(dimeSavedCards.id, card.id)).limit(1)
  const customer = await loadCustomer(card.customerId)
  return {
    card: {
      id: updated!.id,
      customer_id: updated!.customerId,
      customer_name: userFullName(customer),
      shipping_id: customer.shippingId,
      brand: updated!.brand,
      last_four: updated!.lastFour,
      expiry: updated!.expiry,
      consent_at: iso(updated!.consentAt),
      disabled_at: iso(updated!.disabledAt),
      created_at: iso(updated!.createdAt),
      active: !updated!.disabledAt,
    },
  }
}

export async function listAdminDimeCardRequests(opts: {
  status?: string | null
  query?: string | null
  limit?: number
  offset?: number
}) {
  const limit = opts.limit ?? 25
  const offset = opts.offset ?? 0
  const filters = []
  if (opts.status) filters.push(eq(dimeCardRequests.status, opts.status))
  const needle = (opts.query || '').trim()
  if (needle) {
    const customerIds = await searchCustomerIds(needle)
    const pattern = `%${needle}%`
    const queryFilters = [ilike(dimeCardRequests.referenceId, pattern), ilike(dimeCardRequests.status, pattern)]
    if (customerIds.length) queryFilters.push(inArray(dimeCardRequests.customerId, customerIds))
    filters.push(or(...queryFilters)!)
  }

  const whereClause = filters.length ? and(...filters) : undefined
  const [agg] = await db.select({ value: count() }).from(dimeCardRequests).where(whereClause)
  const rows = await db
    .select()
    .from(dimeCardRequests)
    .where(whereClause)
    .orderBy(desc(dimeCardRequests.createdAt), desc(dimeCardRequests.id))
    .limit(limit)
    .offset(offset)

  const customerIds = [...new Set(rows.map((row) => row.customerId))]
  const cardIds = [...new Set(rows.map((row) => row.savedCardId).filter((id): id is string => Boolean(id)))]
  const [customerRows, cardRows] = await Promise.all([
    customerIds.length ? db.select().from(users).where(inArray(users.id, customerIds)) : Promise.resolve([]),
    cardIds.length ? db.select().from(dimeSavedCards).where(inArray(dimeSavedCards.id, cardIds)) : Promise.resolve([]),
  ])
  const customerById = new Map(customerRows.map((row) => [row.id, row]))
  const cardById = new Map(cardRows.map((row) => [row.id, row]))

  return {
    requests: rows.map((request) => {
      const customer = customerById.get(request.customerId)
      const card = request.savedCardId ? cardById.get(request.savedCardId) : null
      return {
        id: request.id,
        customer_id: request.customerId,
        customer_name: customer ? userFullName(customer) : null,
        shipping_id: customer?.shippingId ?? null,
        reference_id: request.referenceId,
        status: request.status,
        saved_card_id: request.savedCardId,
        last_four: card?.lastFour ?? null,
        brand: card?.brand ?? null,
        created_at: iso(request.createdAt),
        updated_at: iso(request.updatedAt),
      }
    }),
    total: agg?.value ?? 0,
    limit,
    offset,
  }
}

export async function listAdminDimeWebhooks(opts: {
  query?: string | null
  unprocessedOnly?: boolean
  limit?: number
  offset?: number
}) {
  const limit = opts.limit ?? 25
  const offset = opts.offset ?? 0
  const filters = []
  if (opts.unprocessedOnly) filters.push(sql`${dimeWebhookEvents.processedAt} is null`)
  const needle = (opts.query || '').trim()
  if (needle) {
    const pattern = `%${needle}%`
    filters.push(
      or(
        ilike(dimeWebhookEvents.eventId, pattern),
        ilike(dimeWebhookEvents.eventType, pattern),
        ilike(dimeWebhookEvents.resourceId, pattern),
      )!,
    )
  }
  const whereClause = filters.length ? and(...filters) : undefined
  const [agg] = await db.select({ value: count() }).from(dimeWebhookEvents).where(whereClause)
  const rows = await db
    .select()
    .from(dimeWebhookEvents)
    .where(whereClause)
    .orderBy(desc(dimeWebhookEvents.receivedAt), desc(dimeWebhookEvents.eventId))
    .limit(limit)
    .offset(offset)

  return {
    events: rows.map((event) => ({
      event_id: event.eventId,
      event_type: event.eventType,
      resource_id: event.resourceId,
      last_error: event.lastError,
      received_at: iso(event.receivedAt),
      processed_at: iso(event.processedAt),
    })),
    total: agg?.value ?? 0,
    limit,
    offset,
  }
}

export async function reprocessAdminDimeWebhook(eventId: string, admin: UserRow) {
  const [event] = await db
    .select()
    .from(dimeWebhookEvents)
    .where(eq(dimeWebhookEvents.eventId, eventId))
    .limit(1)
  if (!event) throw new AppError('Webhook event not found.', 404)

  try {
    if (event.eventType === 'payment.succeeded' || event.eventType === 'payment.failed') {
      if (!event.resourceId) {
        throw new AppError('This webhook has no resource ID to reconcile.')
      }
      const tx = await dimeRequest<DimeTransaction>(
        `/transactions/${encodeURIComponent(event.resourceId)}`,
      )
      const originId = tx.origin_id || tx.order?.origin_id || null
      if (!originId) throw new AppError('Dime did not return an origin ID for this payment.')
      const [attempt] = await db
        .select()
        .from(dimePaymentAttempts)
        .where(eq(dimePaymentAttempts.originId, originId))
        .limit(1)
      if (!attempt) throw new AppError('No matching payment attempt was found.', 404)
      const customer = await loadCustomer(attempt.customerId)
      await reconcileAttempt(customer, attempt)
    } else if (event.eventType.startsWith('card_request.')) {
      if (!event.resourceId) {
        throw new AppError('This webhook has no resource ID to reconcile.')
      }
      const [request] = await db
        .select()
        .from(dimeCardRequests)
        .where(eq(dimeCardRequests.requestToken, event.resourceId))
        .limit(1)
      if (!request) throw new AppError('No matching card setup request was found.', 404)
      const customer = await loadCustomer(request.customerId)
      try {
        await completeCardSetup(customer, request.id)
      } catch {
        // Verification may still be pending; the customer flow handles that.
      }
    }

    await db
      .update(dimeWebhookEvents)
      .set({ processedAt: new Date(), lastError: null })
      .where(eq(dimeWebhookEvents.eventId, event.eventId))
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Webhook reprocess failed'
    await db
      .update(dimeWebhookEvents)
      .set({ lastError: message.slice(0, 500) })
      .where(eq(dimeWebhookEvents.eventId, event.eventId))
    throw err instanceof AppError ? err : new AppError(message, 502)
  }

  await logEntityAction(
    admin,
    'dime.webhook.reprocessed',
    'dime_webhook',
    event.eventId.slice(0, 36),
    `Reprocessed Dime webhook ${event.eventId}`,
    { event_id: event.eventId, event_type: event.eventType },
  )

  const [updated] = await db
    .select()
    .from(dimeWebhookEvents)
    .where(eq(dimeWebhookEvents.eventId, event.eventId))
    .limit(1)
  return {
    event: {
      event_id: updated!.eventId,
      event_type: updated!.eventType,
      resource_id: updated!.resourceId,
      last_error: updated!.lastError,
      received_at: iso(updated!.receivedAt),
      processed_at: iso(updated!.processedAt),
    },
  }
}

