import { randomBytes } from 'node:crypto'
import { and, count, desc, eq } from 'drizzle-orm'
import { Router } from 'express'
import { validate as validateUuid } from 'uuid'
import {
  CLERK_PERMISSION_LABELS,
  CLERK_PERMISSIONS,
  JAMAICA_PARISHES,
  PAYMENT_METHODS,
} from '../constants.js'
import { db } from '../db/index.js'
import { auditLogs, users } from '../db/schema/index.js'
import { auditLogToDict } from '../lib/auditDto.js'
import { announcementToDict, broadcastJobToDict } from '../lib/announcementDto.js'
import { handleRouteError, sendError } from '../lib/errors.js'
import { routeParam } from '../lib/routeParams.js'
import { clerkToDict } from '../lib/userDto.js'
import { permissionRequired, requireAdmin, type AuthRequest } from '../middleware/auth.js'
import {
  getBankTransferProofSubmissionStats,
  getCustomerSignupStats,
  getRecentCustomerSignups,
  getDeliveryRequestSubmissionStats,
  getMonthlyGrowth,
  getOverview,
  getPackagesByStatus,
  getPackagesTimeline,
  getPreAlertsVsReceives,
  getWeightDistribution,
} from '../services/adminStatsService.js'
import {
  broadcastAnnouncement,
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncement,
  latestBroadcastJob,
  listAdminAnnouncements,
  previewTargetRecipients,
  updateAnnouncement,
} from '../services/announcementService.js'
import { normalizePhone } from '../services/authService.js'
import { normalizeClerkPermissions } from '../services/clerkPermissionService.js'
import { EmailServiceError, sendClerkInviteEmail } from '../services/emailService.js'
import {
  getCustomerEmailNotificationSettings,
  setCustomerEmailNotificationsEnabled,
} from '../services/notificationSettingsService.js'
import {
  disableAdminDimeCard,
  getAdminDimeAttempt,
  getDimeAdminSummary,
  listAdminDimeAttempts,
  listAdminDimeCardRequests,
  listAdminDimeCards,
  listAdminDimeWebhooks,
  reconcileAdminDimeAttempt,
  reconcileAdminDimeRefund,
  refundAdminDimeAttempt,
  reprocessAdminDimeWebhook,
} from '../services/dimeAdminService.js'
import { ensureDimeSchema } from '../services/dimeSchema.js'
import { listAdminInvoices } from '../services/paymentService.js'
import { RateLimitExceeded, assertClerkInviteResendAllowed } from '../services/rateLimitService.js'
import { parseInvoiceDay } from '../lib/dates.js'
import { buildResetUrl, generateResetToken, storeInviteToken } from '../services/resetTokenService.js'
import { generateStaffShippingId } from '../services/staffIdService.js'
import { bumpTokenVersion } from '../services/tokenService.js'
import { hashPassword } from '../services/werkzeugPassword.js'

export const adminRouter = Router()

async function sendClerkInvite(user: typeof users.$inferSelect) {
  const [rawToken, tokenHash] = generateResetToken()
  await storeInviteToken(user.id, tokenHash)
  const inviteUrl = buildResetUrl(rawToken, true)
  sendClerkInviteEmail(user.email, user.firstName, inviteUrl)
}

adminRouter.get('/admin/stats/overview', requireAdmin, async (_req, res) => {
  res.json(await getOverview())
})

adminRouter.get('/admin/stats/customer-signups', requireAdmin, async (_req, res) => {
  res.json(await getCustomerSignupStats())
})

adminRouter.get('/admin/stats/recent-signups', requireAdmin, async (req, res) => {
  let days = parseInt(String(req.query.days ?? '7'), 10)
  let limit = parseInt(String(req.query.limit ?? '5'), 10)
  let offset = parseInt(String(req.query.offset ?? '0'), 10)
  if (Number.isNaN(days) || Number.isNaN(limit) || Number.isNaN(offset)) {
    return res.status(400).json({ error: 'Invalid pagination' })
  }
  res.json(await getRecentCustomerSignups(days, limit, offset))
})

adminRouter.get('/admin/stats/delivery-requests', requireAdmin, async (_req, res) => {
  res.json(await getDeliveryRequestSubmissionStats())
})

adminRouter.get('/admin/stats/bank-transfer-proofs', requireAdmin, async (_req, res) => {
  res.json(await getBankTransferProofSubmissionStats())
})

adminRouter.get('/admin/stats/packages-timeline', requireAdmin, async (req, res) => {
  let days = parseInt(String(req.query.days ?? '30'), 10)
  if (Number.isNaN(days)) days = 30
  days = Math.max(7, Math.min(days, 90))
  res.json({ timeline: await getPackagesTimeline(days) })
})

adminRouter.get('/admin/stats/by-status', requireAdmin, async (_req, res) => {
  res.json({ statuses: await getPackagesByStatus() })
})

adminRouter.get('/admin/stats/weight-distribution', requireAdmin, async (_req, res) => {
  res.json({ distribution: await getWeightDistribution() })
})

adminRouter.get('/admin/stats/pre-alerts-vs-receives', requireAdmin, async (req, res) => {
  let days = parseInt(String(req.query.days ?? '30'), 10)
  if (Number.isNaN(days)) days = 30
  days = Math.max(7, Math.min(days, 90))
  res.json({ series: await getPreAlertsVsReceives(days) })
})

adminRouter.get('/admin/stats/monthly-growth', requireAdmin, async (req, res) => {
  let months = parseInt(String(req.query.months ?? '12'), 10)
  if (Number.isNaN(months)) months = 12
  months = Math.max(3, Math.min(months, 24))
  res.json(await getMonthlyGrowth(months))
})

adminRouter.get('/admin/activity', permissionRequired('activity'), async (req, res) => {
  let limit = parseInt(String(req.query.limit ?? '50'), 10)
  let offset = parseInt(String(req.query.offset ?? '0'), 10)
  const action = String(req.query.action ?? '').trim()

  limit = Math.max(1, Math.min(limit, 100))
  offset = Math.max(0, offset)

  const filters = [eq(auditLogs.entityType, 'package')]
  if (action) filters.push(eq(auditLogs.action, action))

  const whereClause = and(...filters)

  const [{ value: total }] = await db.select({ value: count() }).from(auditLogs).where(whereClause)

  const logs = await db
    .select()
    .from(auditLogs)
    .where(whereClause)
    .orderBy(desc(auditLogs.createdAt))
    .offset(offset)
    .limit(limit)

  res.json({ activity: logs.map(auditLogToDict), total })
})

adminRouter.get('/admin/clerk-permissions', requireAdmin, (_req, res) => {
  res.json({
    permissions: CLERK_PERMISSIONS.map((code) => ({
      code,
      label: CLERK_PERMISSION_LABELS[code],
    })),
  })
})

adminRouter.get('/admin/clerks', requireAdmin, async (req, res) => {
  const includeSuspended = ['1', 'true', 'yes'].includes(
    String(req.query.include_suspended ?? 'true').toLowerCase(),
  )

  const rows = await db
    .select()
    .from(users)
    .where(
      includeSuspended ? eq(users.role, 'clerk') : and(eq(users.role, 'clerk'), eq(users.isActive, true)),
    )
    .orderBy(desc(users.isActive), desc(users.createdAt))

  res.json({ clerks: rows.map(clerkToDict) })
})

adminRouter.post('/admin/clerks', requireAdmin, async (req, res) => {
  const data = req.body ?? {}
  const email = String(data.email ?? '')
    .trim()
    .toLowerCase()

  const missing = ['first_name', 'last_name', 'email'].filter((f) => !data[f])
  if (missing.length) {
    return sendError(res, `Missing required fields: ${missing.join(', ')}`)
  }

  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  if (existing) return sendError(res, 'An account with this email already exists', 409)

  let contactNumber = ''
  if (data.contact_number) {
    try {
      contactNumber = normalizePhone(String(data.contact_number))
    } catch (err) {
      return sendError(res, err instanceof Error ? err.message : 'Invalid contact number')
    }
  }

  const parish = String(data.parish ?? '').trim()
  if (parish && !(JAMAICA_PARISHES as readonly string[]).includes(parish)) {
    return sendError(res, 'Invalid parish')
  }

  const permissions = normalizeClerkPermissions(data.permissions)
  const unusableSecret = randomBytes(32).toString('base64url')

  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash: hashPassword(unusableSecret),
      firstName: String(data.first_name).trim(),
      lastName: String(data.last_name).trim(),
      contactNumber,
      parish: parish || null,
      trn: null,
      shippingId: await generateStaffShippingId(),
      role: 'clerk',
      clerkPermissions: permissions,
      mustSetPassword: true,
      isActive: true,
    })
    .returning()

  try {
    await sendClerkInvite(user!)
  } catch (err) {
    console.error(`Clerk invite email failed for ${email}:`, err)
    return sendError(res, 'Clerk created but invite email could not be sent', 503)
  }

  res.status(201).json({ user: clerkToDict(user!) })
})

adminRouter.patch('/admin/clerks/:userId', requireAdmin, async (req, res) => {
  const userId = String(req.params.userId)
  if (!validateUuid(userId)) return sendError(res, 'Invalid user ID')

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user || user.role !== 'clerk') return sendError(res, 'Clerk not found', 404)

  const data = req.body ?? {}
  let bumpTokens = false
  const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() }

  if ('permissions' in data) {
    const permissions = normalizeClerkPermissions(data.permissions)
    if (JSON.stringify(permissions) !== JSON.stringify(user.clerkPermissions ?? [])) {
      updates.clerkPermissions = permissions
      bumpTokens = true
    }
  }

  if ('first_name' in data) updates.firstName = String(data.first_name ?? '').trim()
  if ('last_name' in data) updates.lastName = String(data.last_name ?? '').trim()

  if ('contact_number' in data) {
    if (data.contact_number) {
      try {
        updates.contactNumber = normalizePhone(String(data.contact_number))
      } catch (err) {
        return sendError(res, err instanceof Error ? err.message : 'Invalid contact number')
      }
    } else {
      updates.contactNumber = ''
    }
  }

  if ('parish' in data) {
    const parishValue = String(data.parish ?? '').trim()
    if (parishValue && !(JAMAICA_PARISHES as readonly string[]).includes(parishValue)) {
      return sendError(res, 'Invalid parish')
    }
    updates.parish = parishValue || null
  }

  if ('is_active' in data) {
    const isActive = Boolean(data.is_active)
    if (isActive !== user.isActive) {
      updates.isActive = isActive
      if (!isActive) bumpTokens = true
    }
  }

  if (bumpTokens) {
    await bumpTokenVersion(user, false)
    updates.tokenVersion = (user.tokenVersion ?? 0) + 1
  }

  const [updated] = await db.update(users).set(updates).where(eq(users.id, userId)).returning()
  res.json({ user: clerkToDict(updated!) })
})

adminRouter.post('/admin/clerks/:userId/resend-invite', requireAdmin, async (req: AuthRequest, res) => {
  const admin = req.user!
  try {
    assertClerkInviteResendAllowed(admin.id)
  } catch (err) {
    if (err instanceof RateLimitExceeded) return sendError(res, err.message, 429)
    throw err
  }

  const userId = String(req.params.userId)
  if (!validateUuid(userId)) return sendError(res, 'Invalid user ID')

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user || user.role !== 'clerk' || !user.isActive) {
    return sendError(res, 'Clerk not found', 404)
  }

  try {
    await sendClerkInvite(user)
  } catch (err) {
    console.error(`Clerk invite resend failed for ${user.email}:`, err)
    if (err instanceof EmailServiceError) {
      return sendError(res, 'Invite email could not be sent', 503)
    }
    return sendError(res, 'Invite email could not be sent', 503)
  }

  res.json({ message: 'Invite email sent' })
})

adminRouter.post('/admin/clerks/:userId/reactivate', requireAdmin, async (req, res) => {
  const userId = String(req.params.userId)
  if (!validateUuid(userId)) return sendError(res, 'Invalid user ID')

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user || user.role !== 'clerk') return sendError(res, 'Clerk not found', 404)

  const [updated] = await db
    .update(users)
    .set({ isActive: true, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning()

  res.json({ user: clerkToDict(updated!) })
})

adminRouter.delete('/admin/clerks/:userId', requireAdmin, async (req, res) => {
  const userId = String(req.params.userId)
  if (!validateUuid(userId)) return sendError(res, 'Invalid user ID')

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) return sendError(res, 'User not found', 404)
  if (user.role !== 'clerk') return sendError(res, 'User is not a clerk')

  await bumpTokenVersion(user, false)
  const [updated] = await db
    .update(users)
    .set({ isActive: false, tokenVersion: (user.tokenVersion ?? 0) + 1, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning()

  res.json({ user: clerkToDict(updated!) })
})

adminRouter.get('/admin/announcements', requireAdmin, async (_req, res) => {
  const rows = await listAdminAnnouncements()
  const result = await Promise.all(
    rows.map(async (a) => announcementToDict(a, { job: await latestBroadcastJob(a) })),
  )
  res.json({ announcements: result })
})

adminRouter.post('/admin/announcements/preview-recipients', requireAdmin, async (req, res) => {
  const data = req.body ?? {}
  const criteria = data.target_criteria ?? data
  try {
    const preview = await previewTargetRecipients(criteria)
    res.json({ preview })
  } catch (err) {
    return sendError(res, err instanceof Error ? err.message : 'Invalid request')
  }
})

adminRouter.post('/admin/announcements', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const announcement = await createAnnouncement(req.user!, req.body ?? {})
    const job = await latestBroadcastJob(announcement)
    res.status(201).json({ announcement: announcementToDict(announcement, { job }) })
  } catch (err) {
    return sendError(res, err instanceof Error ? err.message : 'Invalid request')
  }
})

adminRouter.patch('/admin/announcements/:announcementId', requireAdmin, async (req: AuthRequest, res) => {
  const announcementId = String(req.params.announcementId)
  if (!validateUuid(announcementId)) return sendError(res, 'Invalid announcement ID')

  const announcement = await getAnnouncement(announcementId)
  if (!announcement) return sendError(res, 'Announcement not found', 404)

  try {
    const updated = await updateAnnouncement(announcement, req.user!, req.body ?? {})
    const job = await latestBroadcastJob(updated)
    res.json({ announcement: announcementToDict(updated, { job }) })
  } catch (err) {
    return sendError(res, err instanceof Error ? err.message : 'Invalid request')
  }
})

adminRouter.delete('/admin/announcements/:announcementId', requireAdmin, async (req: AuthRequest, res) => {
  const announcementId = String(req.params.announcementId)
  if (!validateUuid(announcementId)) return sendError(res, 'Invalid announcement ID')

  const announcement = await getAnnouncement(announcementId)
  if (!announcement) return sendError(res, 'Announcement not found', 404)

  await deleteAnnouncement(announcement, req.user!)
  res.json({ message: 'Deleted' })
})

adminRouter.post(
  '/admin/announcements/:announcementId/broadcast',
  requireAdmin,
  async (req: AuthRequest, res) => {
    const announcementId = String(req.params.announcementId)
    if (!validateUuid(announcementId)) return sendError(res, 'Invalid announcement ID')

    const announcement = await getAnnouncement(announcementId)
    if (!announcement) return sendError(res, 'Announcement not found', 404)

    const data = req.body ?? {}
    const channels = (data.channels as string[] | undefined) ?? ['in_app']
    const alsoShowBanner = Boolean(data.also_show_banner)

    try {
      const job = await broadcastAnnouncement(announcement, req.user!, {
        channels,
        alsoShowBanner,
      })
      res.json({
        announcement: announcementToDict(announcement, { job }),
        broadcast_job: broadcastJobToDict(job),
      })
    } catch (err) {
      return sendError(res, err instanceof Error ? err.message : 'Invalid request')
    }
  },
)

adminRouter.get('/admin/settings/customer-email-notifications', requireAdmin, async (_req, res) => {
  res.json(await getCustomerEmailNotificationSettings())
})

adminRouter.patch('/admin/settings/customer-email-notifications', requireAdmin, async (req: AuthRequest, res) => {
  const data = req.body ?? {}
  if (!('enabled' in data)) return sendError(res, 'enabled is required')
  if (typeof data.enabled !== 'boolean') return sendError(res, 'enabled must be a boolean')

  const settings = await setCustomerEmailNotificationsEnabled(data.enabled, req.user!)
  res.json(settings)
})

adminRouter.get('/admin/invoices', requireAdmin, async (req, res) => {
  const method = String(req.query.method ?? '')
    .trim()
    .toLowerCase() || null
  if (method && !(PAYMENT_METHODS as readonly string[]).includes(method)) {
    return sendError(res, 'Invalid payment method')
  }

  let dateFrom: Date | null
  let dateTo: Date | null
  try {
    dateFrom = parseInvoiceDay(req.query.from as string | undefined)
    dateTo = parseInvoiceDay(req.query.to as string | undefined, true)
  } catch (err) {
    return sendError(res, err instanceof Error ? err.message : String(err))
  }

  let limit: number
  let offset: number
  try {
    limit = parseInt(String(req.query.limit ?? 25), 10)
    offset = parseInt(String(req.query.offset ?? 0), 10)
  } catch {
    return sendError(res, 'limit and offset must be integers')
  }
  if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
    return sendError(res, 'limit and offset must be integers')
  }
  if (limit < 1 || limit > 100) return sendError(res, 'limit must be between 1 and 100')
  if (offset < 0) return sendError(res, 'offset must be zero or greater')

  await ensureDimeSchema()
  const payload = await listAdminInvoices({
    dateFrom,
    dateTo,
    method,
    query: req.query.q as string | undefined,
    limit,
    offset,
  })
  return res.json(payload)
})

const DIME_ATTEMPT_STATUSES = ['created', 'pending', 'paid', 'failed', 'unknown'] as const

function parseAdminListPaging(req: { query: Record<string, unknown> }) {
  let limit: number
  let offset: number
  try {
    limit = parseInt(String(req.query.limit ?? 25), 10)
    offset = parseInt(String(req.query.offset ?? 0), 10)
  } catch {
    throw new Error('limit and offset must be integers')
  }
  if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
    throw new Error('limit and offset must be integers')
  }
  if (limit < 1 || limit > 100) throw new Error('limit must be between 1 and 100')
  if (offset < 0) throw new Error('offset must be zero or greater')
  return { limit, offset }
}

adminRouter.get('/admin/dime/summary', requireAdmin, async (_req, res) => {
  try {
    await ensureDimeSchema()
    return res.json(await getDimeAdminSummary())
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.get('/admin/dime/attempts', requireAdmin, async (req, res) => {
  const status = String(req.query.status ?? '')
    .trim()
    .toLowerCase()
  if (status && !(DIME_ATTEMPT_STATUSES as readonly string[]).includes(status)) {
    return sendError(res, 'Invalid payment status')
  }

  let dateFrom: Date | null
  let dateTo: Date | null
  try {
    dateFrom = parseInvoiceDay(req.query.from as string | undefined)
    dateTo = parseInvoiceDay(req.query.to as string | undefined, true)
  } catch (err) {
    return sendError(res, err instanceof Error ? err.message : String(err))
  }

  try {
    const { limit, offset } = parseAdminListPaging(req)
    await ensureDimeSchema()
    return res.json(
      await listAdminDimeAttempts({
        dateFrom,
        dateTo,
        status: status || null,
        query: req.query.q as string | undefined,
        limit,
        offset,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.get('/admin/dime/attempts/:attemptId', requireAdmin, async (req, res) => {
  const attemptId = routeParam(req.params.attemptId)
  if (!validateUuid(attemptId)) return sendError(res, 'Invalid payment attempt')
  try {
    await ensureDimeSchema()
    return res.json(await getAdminDimeAttempt(attemptId))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.post('/admin/dime/attempts/:attemptId/reconcile', requireAdmin, async (req: AuthRequest, res) => {
  const attemptId = routeParam(req.params.attemptId)
  if (!validateUuid(attemptId)) return sendError(res, 'Invalid payment attempt')
  try {
    await ensureDimeSchema()
    return res.json(await reconcileAdminDimeAttempt(attemptId, req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.post('/admin/dime/attempts/:attemptId/refunds', requireAdmin, async (req: AuthRequest, res) => {
  const attemptId = routeParam(req.params.attemptId)
  if (!validateUuid(attemptId)) return sendError(res, 'Invalid payment attempt')
  try {
    await ensureDimeSchema()
    return res.json(
      await refundAdminDimeAttempt(attemptId, req.user!, {
        amount: req.body?.amount,
        reason: req.body?.reason,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.post('/admin/dime/refunds/:refundId/reconcile', requireAdmin, async (req: AuthRequest, res) => {
  const refundId = routeParam(req.params.refundId)
  if (!validateUuid(refundId)) return sendError(res, 'Invalid refund')
  try {
    await ensureDimeSchema()
    return res.json(await reconcileAdminDimeRefund(refundId, req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.get('/admin/dime/cards', requireAdmin, async (req, res) => {
  try {
    const { limit, offset } = parseAdminListPaging(req)
    await ensureDimeSchema()
    return res.json(
      await listAdminDimeCards({
        query: req.query.q as string | undefined,
        includeDisabled: String(req.query.include_disabled ?? '') === '1',
        limit,
        offset,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.post('/admin/dime/cards/:cardId/disable', requireAdmin, async (req: AuthRequest, res) => {
  const cardId = routeParam(req.params.cardId)
  if (!validateUuid(cardId)) return sendError(res, 'Invalid saved card')
  try {
    await ensureDimeSchema()
    return res.json(await disableAdminDimeCard(cardId, req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.get('/admin/dime/card-requests', requireAdmin, async (req, res) => {
  try {
    const { limit, offset } = parseAdminListPaging(req)
    await ensureDimeSchema()
    return res.json(
      await listAdminDimeCardRequests({
        status: String(req.query.status ?? '').trim() || null,
        query: req.query.q as string | undefined,
        limit,
        offset,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.get('/admin/dime/webhooks', requireAdmin, async (req, res) => {
  try {
    const { limit, offset } = parseAdminListPaging(req)
    await ensureDimeSchema()
    return res.json(
      await listAdminDimeWebhooks({
        query: req.query.q as string | undefined,
        unprocessedOnly: String(req.query.unprocessed ?? '') === '1',
        limit,
        offset,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

adminRouter.post('/admin/dime/webhooks/:eventId/reprocess', requireAdmin, async (req: AuthRequest, res) => {
  const eventId = routeParam(req.params.eventId).trim()
  if (!eventId) return sendError(res, 'Invalid webhook event')
  try {
    await ensureDimeSchema()
    return res.json(await reprocessAdminDimeWebhook(eventId, req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})
