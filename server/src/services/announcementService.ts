import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { defer, getBroadcastRunner } from '../cloudflareEnv.js'
import { withDatabase } from '../db/index.js'
import { validate as validateUuid } from 'uuid'
import { PACKAGE_STATUSES, UNIDENTIFIED_HOLDER_SHIPPING_ID } from '../constants.js'
import { db } from '../db/index.js'
import {
  announcementDismissals,
  announcementReads,
  announcementRecipients,
  announcements,
  broadcastJobs,
  packages,
  users,
  type UserRow,
} from '../db/schema/index.js'
import { announcementToBannerDict, announcementToDict } from '../lib/serializers/announcement.js'

const CONTEXT_AUDIENCES: Record<string, string[]> = {
  public: ['public', 'all'],
  customer: ['public', 'customers', 'all'],
  staff: ['public', 'staff', 'all'],
}

const SEVERITY_ORDER: Record<string, number> = { urgent: 3, warning: 2, info: 1 }

function audiencesForContext(context: string): string[] {
  return CONTEXT_AUDIENCES[context] ?? CONTEXT_AUDIENCES.public!
}

function activeTimeFilter() {
  const now = new Date()
  return and(
    eq(announcements.isActive, true),
    lte(announcements.startsAt, now),
    or(isNull(announcements.endsAt), gt(announcements.endsAt, now)),
  )
}

async function targetedRecipientAnnouncementIds(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ announcementId: announcementRecipients.announcementId })
    .from(announcementRecipients)
    .where(eq(announcementRecipients.userId, userId))
  return new Set(rows.map((r) => r.announcementId))
}

/** Targeted banners/inbox only visible to listed recipients (Flask `_targeted_visibility_filter`). */
function passesTargetedVisibility(
  announcement: { targetMode: string | null; id: string },
  user: UserRow | null | undefined,
  recipientAnnouncementIds: Set<string> | null,
): boolean {
  if (announcement.targetMode !== 'targeted') return true
  if (!user || !recipientAnnouncementIds) return false
  return recipientAnnouncementIds.has(announcement.id)
}

export async function listActiveBanners(context: string, user?: UserRow | null) {
  const audiences = audiencesForContext(context)
  const rows = await db
    .select()
    .from(announcements)
    .where(
      and(
        activeTimeFilter(),
        inArray(announcements.audience, audiences),
        inArray(announcements.displayAs, ['banner', 'modal']),
      ),
    )

  let dismissedIds = new Set<string>()
  let recipientIds: Set<string> | null = null
  if (user) {
    const dismissals = await db
      .select()
      .from(announcementDismissals)
      .where(eq(announcementDismissals.userId, user.id))
    dismissedIds = new Set(dismissals.map((d) => d.announcementId))
    recipientIds = await targetedRecipientAnnouncementIds(user.id)
  }

  const visible = rows.filter(
    (a) => !dismissedIds.has(a.id) && passesTargetedVisibility(a, user, recipientIds),
  )
  visible.sort((a, b) => {
    const sev = (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0)
    if (sev !== 0) return sev
    return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
  })

  return visible.map(announcementToBannerDict)
}

export function pickPrimaryBanner(banners: Array<Record<string, unknown>>) {
  if (!banners.length) return null
  const bannerType = banners.find((b) => b.display_as === 'banner')
  return bannerType ?? banners[0] ?? null
}

export async function listUserInbox(user: UserRow) {
  let audiences = audiencesForContext(user.role === 'customer' ? 'customer' : 'staff')
  if (user.role === 'admin') audiences = ['public', 'customers', 'staff', 'all']

  const now = new Date()
  const rows = await db
    .select()
    .from(announcements)
    .where(
      and(
        isNotNull(announcements.broadcastAt),
        inArray(announcements.audience, audiences),
        eq(announcements.isActive, true),
        or(isNull(announcements.endsAt), gt(announcements.endsAt, now)),
      ),
    )
    .orderBy(desc(announcements.broadcastAt))
    .limit(100)

  const recipientIds = await targetedRecipientAnnouncementIds(user.id)
  const visible = rows.filter((a) => passesTargetedVisibility(a, user, recipientIds))

  const reads = await db
    .select()
    .from(announcementReads)
    .where(eq(announcementReads.userId, user.id))
  const readIds = new Set(reads.map((r) => r.announcementId))

  return visible.map((a) => ({
    ...announcementToDict(a, { includeBody: true }),
    is_read: readIds.has(a.id),
  }))
}

export async function dismissAnnouncement(user: UserRow, announcementId: string): Promise<void> {
  const [announcement] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1)
  if (!announcement) throw new Error('Announcement not found')
  if (!announcement.dismissible) throw new Error('This announcement cannot be dismissed')

  const [existing] = await db
    .select()
    .from(announcementDismissals)
    .where(
      and(
        eq(announcementDismissals.userId, user.id),
        eq(announcementDismissals.announcementId, announcementId),
      ),
    )
    .limit(1)
  if (existing) return

  await db.insert(announcementDismissals).values({
    userId: user.id,
    announcementId,
  })
}

export async function markAnnouncementRead(user: UserRow, announcementId: string): Promise<void> {
  const [announcement] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1)
  if (!announcement) throw new Error('Announcement not found')

  const [existing] = await db
    .select()
    .from(announcementReads)
    .where(and(eq(announcementReads.userId, user.id), eq(announcementReads.announcementId, announcementId)))
    .limit(1)
  if (existing) return

  await db.insert(announcementReads).values({
    userId: user.id,
    announcementId,
  })
}

const ANNOUNCEMENT_AUDIENCES = ['public', 'customers', 'staff', 'all'] as const
const ANNOUNCEMENT_SEVERITIES = ['info', 'warning', 'urgent'] as const
const ANNOUNCEMENT_DISPLAY_TYPES = ['banner', 'modal', 'inbox_only'] as const
const BROADCAST_CHANNELS = ['in_app', 'email'] as const

function parseDt(value: unknown, fieldName: string): Date | null {
  if (value == null || value === '') return null
  if (value instanceof Date) return value
  try {
    return new Date(String(value).replace('Z', '+00:00'))
  } catch {
    throw new Error(`Invalid ${fieldName}`)
  }
}

function validateAnnouncementData(data: Record<string, unknown>, partial = false) {
  const cleaned: Record<string, unknown> = {}

  if ('title' in data || !partial) {
    const title = String(data.title ?? '').trim()
    if (!title) throw new Error('Title is required')
    if (title.length > 120) throw new Error('Title must be 120 characters or fewer')
    cleaned.title = title
  }
  if ('body' in data || !partial) {
    const body = String(data.body ?? '').trim()
    if (!body) throw new Error('Message body is required')
    if (body.length > 5000) throw new Error('Message body must be 5000 characters or fewer')
    cleaned.body = body
  }
  if ('severity' in data || !partial) {
    const severity = String(data.severity ?? 'info').trim().toLowerCase()
    if (!(ANNOUNCEMENT_SEVERITIES as readonly string[]).includes(severity)) throw new Error('Invalid severity')
    cleaned.severity = severity
  }
  if ('audience' in data || !partial) {
    const audience = String(data.audience ?? 'customers').trim().toLowerCase()
    if (!(ANNOUNCEMENT_AUDIENCES as readonly string[]).includes(audience)) throw new Error('Invalid audience')
    cleaned.audience = audience
  }
  if ('display_as' in data || !partial) {
    const displayAs = String(data.display_as ?? 'banner').trim().toLowerCase()
    if (!(ANNOUNCEMENT_DISPLAY_TYPES as readonly string[]).includes(displayAs)) {
      throw new Error('Invalid display type')
    }
    cleaned.display_as = displayAs
  }
  if ('starts_at' in data) cleaned.starts_at = parseDt(data.starts_at, 'starts_at') ?? new Date()
  else if (!partial) cleaned.starts_at = new Date()
  if ('ends_at' in data) cleaned.ends_at = parseDt(data.ends_at, 'ends_at')
  if ('is_active' in data) cleaned.is_active = Boolean(data.is_active)
  if ('dismissible' in data) cleaned.dismissible = Boolean(data.dismissible)

  const startsAt = cleaned.starts_at as Date | undefined
  const endsAt = cleaned.ends_at as Date | null | undefined
  if (endsAt && startsAt && endsAt <= startsAt) throw new Error('End date must be after start date')

  return cleaned
}

export async function listAdminAnnouncements() {
  return db.select().from(announcements).orderBy(desc(announcements.createdAt))
}

export async function getAnnouncement(announcementId: string) {
  const [row] = await db.select().from(announcements).where(eq(announcements.id, announcementId)).limit(1)
  return row ?? null
}

function parseUuidList(values: unknown): string[] {
  if (!values) return []
  if (!Array.isArray(values)) throw new Error('package_ids must be an array')
  const parsed: string[] = []
  for (const raw of values) {
    const id = String(raw)
    if (!validateUuid(id)) throw new Error(`Invalid package ID: ${raw}`)
    parsed.push(id)
  }
  return parsed
}

function parseStatusList(criteria: Record<string, unknown>): string[] {
  let rawStatuses = criteria.package_statuses
  if (rawStatuses == null && criteria.package_status) {
    rawStatuses = [criteria.package_status]
  }
  if (!rawStatuses) return []
  if (!Array.isArray(rawStatuses)) throw new Error('package_statuses must be an array')
  const statuses: string[] = []
  const seen = new Set<string>()
  for (const raw of rawStatuses) {
    const status = String(raw || '')
      .trim()
      .toLowerCase()
    if (!status || seen.has(status)) continue
    if (!(PACKAGE_STATUSES as readonly string[]).includes(status)) {
      throw new Error(`Invalid package status filter: ${status}`)
    }
    seen.add(status)
    statuses.push(status)
  }
  return statuses
}

export function validateTargetCriteria(criteria: unknown): Record<string, unknown> {
  if (!criteria || typeof criteria !== 'object') {
    throw new Error('Targeting criteria are required for targeted announcements')
  }
  const raw = criteria as Record<string, unknown>
  const packageIds = parseUuidList(raw.package_ids)
  const packageStatuses = parseStatusList(raw)
  let shipmentId: string | undefined
  if (raw.shipment_id) {
    const sid = String(raw.shipment_id)
    if (!validateUuid(sid)) throw new Error('Invalid shipment ID')
    shipmentId = sid
  }
  if (!packageIds.length && !shipmentId && !packageStatuses.length) {
    throw new Error(
      'Select at least one target: specific packages, a departure, or a package status',
    )
  }
  const cleaned: Record<string, unknown> = {}
  if (packageIds.length) cleaned.package_ids = packageIds
  if (shipmentId) cleaned.shipment_id = shipmentId
  if (packageStatuses.length) cleaned.package_statuses = packageStatuses
  return cleaned
}

export async function resolveTargetPackages(criteria: Record<string, unknown>) {
  const cleaned = validateTargetCriteria(criteria)
  const conditions = [
    eq(users.isActive, true),
    eq(users.role, 'customer'),
    ne(users.shippingId, UNIDENTIFIED_HOLDER_SHIPPING_ID),
  ]

  const packageIds = (cleaned.package_ids as string[] | undefined) ?? []
  if (packageIds.length) conditions.push(inArray(packages.id, packageIds))
  if (cleaned.shipment_id) conditions.push(eq(packages.shipmentId, String(cleaned.shipment_id)))
  const statuses = (cleaned.package_statuses as string[] | undefined) ?? []
  if (statuses.length) conditions.push(inArray(packages.status, statuses))

  return db
    .select({ pkg: packages, customer: users })
    .from(packages)
    .innerJoin(users, eq(packages.customerId, users.id))
    .where(and(...conditions))
    .orderBy(packages.trackingNumber)
}

export async function previewTargetRecipients(criteria: unknown) {
  const rows = await resolveTargetPackages(criteria as Record<string, unknown>)
  const byCustomer = new Map<
    string,
    { name: string; email: string | null; tracking_numbers: string[] }
  >()
  for (const { pkg, customer } of rows) {
    const existing = byCustomer.get(customer.id)
    if (existing) {
      existing.tracking_numbers.push(pkg.trackingNumber)
    } else {
      byCustomer.set(customer.id, {
        name: `${customer.firstName} ${customer.lastName}`.trim(),
        email: customer.email,
        tracking_numbers: [pkg.trackingNumber],
      })
    }
  }
  const customers = [...byCustomer.entries()]
    .sort((a, b) => a[1].name.localeCompare(b[1].name))
    .map(([userId, info]) => ({
      user_id: userId,
      name: info.name,
      email: info.email,
      package_count: info.tracking_numbers.length,
      tracking_numbers: info.tracking_numbers,
    }))
  return {
    package_count: rows.length,
    customer_count: customers.length,
    customers,
  }
}

async function storeTargetRecipients(
  announcementId: string,
  rows: Array<{ pkg: typeof packages.$inferSelect; customer: UserRow }>,
) {
  await db.delete(announcementRecipients).where(eq(announcementRecipients.announcementId, announcementId))
  const grouped = new Map<string, { customer: UserRow; pkgs: Array<typeof packages.$inferSelect> }>()
  for (const row of rows) {
    const existing = grouped.get(row.customer.id)
    if (existing) existing.pkgs.push(row.pkg)
    else grouped.set(row.customer.id, { customer: row.customer, pkgs: [row.pkg] })
  }
  for (const { customer, pkgs } of grouped.values()) {
    await db.insert(announcementRecipients).values({
      announcementId,
      userId: customer.id,
      packageIds: pkgs.map((p) => p.id),
      trackingNumbers: pkgs.map((p) => p.trackingNumber),
    })
  }
}

export async function createAnnouncement(actor: UserRow, data: Record<string, unknown>) {
  const cleaned = validateAnnouncementData(data)
  const dismissible = cleaned.dismissible !== false
  const targetMode = String(data.target_mode ?? 'broadcast').trim().toLowerCase() || 'broadcast'
  let targetCriteria: Record<string, unknown> | null = null
  if (targetMode === 'targeted') {
    targetCriteria = validateTargetCriteria(data.target_criteria ?? data)
  }

  const [announcement] = await db
    .insert(announcements)
    .values({
      title: cleaned.title as string,
      body: cleaned.body as string,
      severity: (cleaned.severity as string) ?? 'info',
      audience: (cleaned.audience as string) ?? 'customers',
      targetMode,
      targetCriteria,
      displayAs: (cleaned.display_as as string) ?? 'banner',
      startsAt: (cleaned.starts_at as Date) ?? new Date(),
      endsAt: (cleaned.ends_at as Date | null) ?? null,
      isActive: cleaned.is_active !== false,
      dismissible,
      createdById: actor.id,
    })
    .returning()

  return announcement!
}

export async function updateAnnouncement(
  announcement: typeof announcements.$inferSelect,
  _actor: UserRow,
  data: Record<string, unknown>,
) {
  const cleaned = validateAnnouncementData(data, true)
  const updates: Partial<typeof announcements.$inferInsert> = { updatedAt: new Date() }
  if (cleaned.title != null) updates.title = cleaned.title as string
  if (cleaned.body != null) updates.body = cleaned.body as string
  if (cleaned.severity != null) updates.severity = cleaned.severity as string
  if (cleaned.audience != null) updates.audience = cleaned.audience as string
  if (cleaned.display_as != null) updates.displayAs = cleaned.display_as as string
  if (cleaned.starts_at != null) updates.startsAt = cleaned.starts_at as Date
  if ('ends_at' in cleaned) updates.endsAt = (cleaned.ends_at as Date | null) ?? null
  if (cleaned.is_active != null) updates.isActive = Boolean(cleaned.is_active)
  if (cleaned.dismissible != null) updates.dismissible = Boolean(cleaned.dismissible)

  const [updated] = await db
    .update(announcements)
    .set(updates)
    .where(eq(announcements.id, announcement.id))
    .returning()
  return updated!
}

export async function deleteAnnouncement(
  announcement: typeof announcements.$inferSelect,
  _actor: UserRow,
): Promise<void> {
  await db.delete(announcements).where(eq(announcements.id, announcement.id))
}

export async function latestBroadcastJob(announcement: typeof announcements.$inferSelect) {
  const [job] = await db
    .select()
    .from(broadcastJobs)
    .where(eq(broadcastJobs.announcementId, announcement.id))
    .orderBy(desc(broadcastJobs.createdAt))
    .limit(1)
  return job ?? null
}

export async function broadcastAnnouncement(
  announcement: typeof announcements.$inferSelect,
  _actor: UserRow,
  opts: { channels: string[]; alsoShowBanner?: boolean },
) {
  const normalized = opts.channels.map((c) => c.trim().toLowerCase()).filter(Boolean)
  for (const channel of normalized) {
    if (!(BROADCAST_CHANNELS as readonly string[]).includes(channel)) {
      throw new Error(`Invalid channel: ${channel}`)
    }
  }
  if (!normalized.length) throw new Error('Select at least one broadcast channel')

  if (opts.alsoShowBanner && announcement.displayAs === 'inbox_only') {
    await db.update(announcements).set({ displayAs: 'banner' }).where(eq(announcements.id, announcement.id))
  }

  if (announcement.targetMode === 'targeted') {
    const rows = await resolveTargetPackages(
      (announcement.targetCriteria as Record<string, unknown> | null) ?? {},
    )
    if (!rows.length) {
      throw new Error('No packages match the selected targeting criteria')
    }
    await storeTargetRecipients(announcement.id, rows)
  }

  await db
    .update(announcements)
    .set({ broadcastAt: new Date() })
    .where(eq(announcements.id, announcement.id))

  const [job] = await db
    .insert(broadcastJobs)
    .values({
      announcementId: announcement.id,
      channels: normalized,
      status: normalized.includes('email') ? 'pending' : 'completed',
      startedAt: normalized.includes('email') ? null : new Date(),
      completedAt: normalized.includes('email') ? null : new Date(),
    })
    .returning()

  if (normalized.includes('email')) {
    scheduleEmailBroadcast(job!.id, announcement.id)
  }

  return job!
}

async function recipientUsersForAudience(audience: string): Promise<UserRow[]> {
  const base = and(eq(users.isActive, true))
  if (audience === 'staff') {
    return db
      .select()
      .from(users)
      .where(and(base, inArray(users.role, ['clerk', 'admin'])))
  }
  if (audience === 'all') {
    return db
      .select()
      .from(users)
      .where(and(base, inArray(users.role, ['customer', 'clerk', 'admin'])))
  }
  return db.select().from(users).where(and(base, eq(users.role, 'customer')))
}

const BROADCAST_BATCH_SIZE = 25

export async function processBroadcastBatch(
  jobId: string,
  announcementId: string,
  offset: number,
): Promise<{ done: boolean; nextOffset: number }> {
  const { sendAnnouncementEmail } = await import('./emailService.js')
  const [job] = await db.select().from(broadcastJobs).where(eq(broadcastJobs.id, jobId)).limit(1)
  const [announcement] = await db.select().from(announcements).where(eq(announcements.id, announcementId)).limit(1)
  if (!job || !announcement) return { done: true, nextOffset: offset }

  if (offset === 0) {
    await db
      .update(broadcastJobs)
      .set({ status: 'running', startedAt: job.startedAt ?? new Date() })
      .where(eq(broadcastJobs.id, jobId))
  }

  type EmailTarget = { user: UserRow; trackingNumbers: string[] }
  let emailTargets: EmailTarget[]

  if (announcement.targetMode === 'targeted') {
    const links = await db
      .select({
        user: users,
        trackingNumbers: announcementRecipients.trackingNumbers,
      })
      .from(announcementRecipients)
      .innerJoin(users, eq(announcementRecipients.userId, users.id))
      .where(eq(announcementRecipients.announcementId, announcementId))
    emailTargets = links
      .filter((r) => r.user.isActive)
      .map((r) => ({
        user: r.user,
        trackingNumbers: Array.isArray(r.trackingNumbers) ? r.trackingNumbers : [],
      }))
  } else {
    const audienceUsers = await recipientUsersForAudience(announcement.audience)
    emailTargets = audienceUsers.map((user) => ({ user, trackingNumbers: [] as string[] }))
  }

  const seenEmails = new Set<string>()
  const uniqueTargets: EmailTarget[] = []
  for (const target of emailTargets) {
    const email = (target.user.email || '').trim().toLowerCase()
    if (!email || seenEmails.has(email)) continue
    seenEmails.add(email)
    uniqueTargets.push(target)
  }

  const batch = uniqueTargets.slice(offset, offset + BROADCAST_BATCH_SIZE)
  let sent = 0
  let failed = 0
  for (const { user, trackingNumbers } of batch) {
    let bodyText = announcement.body
    if (trackingNumbers.length) {
      bodyText = `${announcement.body}\n\nYour affected package(s): ${trackingNumbers.join(', ')}`
    }
    try {
      await sendAnnouncementEmail(user.email, user.firstName, announcement.title, bodyText)
      sent += 1
    } catch (err) {
      failed += 1
      console.warn(`Broadcast email failed for ${user.email}:`, err)
    }
  }

  const nextOffset = offset + batch.length
  const done = nextOffset >= uniqueTargets.length
  await db
    .update(broadcastJobs)
    .set({
      sentCount: sql`${broadcastJobs.sentCount} + ${sent}`,
      failedCount: sql`${broadcastJobs.failedCount} + ${failed}`,
      status: done ? 'completed' : 'running',
      completedAt: done ? new Date() : null,
    })
    .where(eq(broadcastJobs.id, jobId))

  return { done, nextOffset }
}

function scheduleEmailBroadcast(jobId: string, announcementId: string): void {
  // Null on Node and on the Render container: batches run in this process.
  // On Workers the binding is set, but starting BroadcastRunnerDO after
  // Hyperdrive writes in this request never resumes, so the same loop runs.
  // The Durable Object class stays in the Workers bundle.
  const runner = getBroadcastRunner()
  if (runner) {
    console.debug('BROADCAST_RUNNER is bound; sending this broadcast in-process')
  }
  defer(() => runEmailBroadcast(jobId, announcementId))
}

async function runEmailBroadcast(jobId: string, announcementId: string) {
  await withDatabase(async () => {
    let offset = 0
    while (true) {
      const result = await processBroadcastBatch(jobId, announcementId, offset)
      if (result.done) break
      offset = result.nextOffset
    }
  })
}
