import { Router } from 'express'
import { jwtRequired, requireAuth, requireAdmin, type AuthRequest } from '../middleware/auth.js'
import { requireBearer, requireCourierOwner, requireCustomer } from '../middleware/deliveryAuth.js'
import { handleRouteError } from '../lib/errors.js'
import { routeParam } from '../lib/routeParams.js'
import { hmacValid } from '../lib/deliveryCrypto.js'
import { requestOtp } from '../services/otpService.js'
import { assertOtpAllowed, getClientIp } from '../services/rateLimitService.js'
import {
  addCourierDocument,
  addCourierVehicle,
  getCourierProfile,
  listCourierOrgsForAdmin,
  registerCourierOwner,
  reviewCourierOrg,
  updateCourierProfile,
} from '../services/courierOrgService.js'
import {
  acceptInvite,
  addBearerDocument,
  inviteBearer,
  listInternalDrivers,
  listOrgBearers,
  listPendingKyc,
  previewInvite,
  reviewBearerKyc,
  setBearerOnline,
  setBearerStatus,
} from '../services/bearerService.js'
import {
  advanceBearerStatus,
  assignDelivery,
  cancelDelivery,
  claimDelivery,
  createCustomerDelivery,
  createFreightHandoff,
  getDeliveryForViewer,
  listBearerJobs as listAssigned,
  listCustomerDeliveries,
  listDispatchDeliveries,
  listOpenJobsForBearer,
  lookupBossRecipient,
  orgCanSeePendingJob,
  quoteCustomerDelivery,
  releaseExpiredInternalPriority,
  scanFreightPickup,
  setDispatchScope,
  updateBearerGps,
  verifyPodAndComplete,
} from '../services/deliveryJobService.js'
import { adjustDeliveryCost, captureAfterAdjustment } from '../services/deliveryPaymentService.js'
import { listFeeRules, updateFeeRule } from '../services/localFeeService.js'
import { getLocalDeliverySettings, setLocalDeliveryEnabled } from '../services/commerceService.js'
import {
  completeDeliveryUpload,
  createDeliveryUpload,
  readLocalDeliveryUpload,
  saveLocalDeliveryUpload,
} from '../services/r2UploadService.js'
import { subscribeRoom, deliveryRoom, dispatchRoom, lastRoomPayload } from '../services/realtimeHub.js'
import { courierPayoutLedger, bearers, courierVehicles } from '../db/schema/index.js'
import { db } from '../db/index.js'
import { desc, eq } from 'drizzle-orm'
import { getOrgForOwner } from '../services/courierOrgService.js'

export const deliveriesRouter = Router()

function clientIp(req: AuthRequest) {
  return getClientIp(req)
}

deliveriesRouter.post('/auth/otp/request', async (req, res) => {
  try {
    const destination = String(req.body?.email ?? req.body?.phone ?? '').trim()
    assertOtpAllowed(destination, getClientIp(req))
    return res.json(await requestOtp(destination, String(req.body?.purpose ?? 'courier_signup'), req.body?.phone ? 'phone' : 'email'))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/auth/courier/register', async (req, res) => {
  try {
    return res.status(201).json(await registerCourierOwner(req.body ?? {}))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/bearer/invites/preview', async (req, res) => {
  try {
    return res.json(await previewInvite(String(req.query.token ?? '')))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/invites/accept', async (req, res) => {
  try {
    return res.json(await acceptInvite(req.body ?? {}))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/uploads/delivery/presign', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(
      await createDeliveryUpload(req.user!, String(req.body?.purpose ?? 'package_photo'), String(req.body?.content_type ?? 'image/jpeg')),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.put('/uploads/delivery/:uploadId', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body?.data_base64 === 'string' ? req.body.data_base64 : '', 'base64')
    return res.json(
      await saveLocalDeliveryUpload(
        req.user!,
        routeParam(req.params.uploadId),
        body,
        String(req.headers['content-type'] ?? req.body?.content_type ?? ''),
      ),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/uploads/delivery/:uploadId/complete', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(await completeDeliveryUpload(req.user!, routeParam(req.params.uploadId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/uploads/delivery-file', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    const file = await readLocalDeliveryUpload(String(req.query.key ?? ''))
    return res.send(file)
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/courier/me', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json(await getCourierProfile(req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.patch('/courier/me', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json(await updateCourierProfile(req.user!, req.body ?? {}))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/courier/documents', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json(await addCourierDocument(req.user!, String(req.body?.doc_type ?? ''), String(req.body?.object_key ?? '')))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/courier/vehicles', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json(await addCourierVehicle(req.user!, req.body ?? {}))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/courier/bearers', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json({ bearers: await listOrgBearers(req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/courier/bearers/invites', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.status(201).json(await inviteBearer(req.user!, req.body ?? {}))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.patch('/courier/bearers/:bearerId', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json(await setBearerStatus(req.user!, routeParam(req.params.bearerId), req.body?.status))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/courier/jobs/open', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    await releaseExpiredInternalPriority()
    const org = await getOrgForOwner(req.user!)
    const jobs = await listDispatchDeliveries({ status: 'pending_dispatch' })
    const visible = []
    for (const job of jobs) {
      if (!orgCanSeePendingJob(job, org?.orgType)) continue
      visible.push(job)
    }
    const serialized = []
    for (const job of visible) serialized.push(await getDeliveryForViewer(job.id, req.user!))
    return res.json({ deliveries: serialized })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/courier/jobs/:deliveryId/assign', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    return res.json(
      await assignDelivery({
        deliveryId: routeParam(req.params.deliveryId),
        bearerId: String(req.body?.bearer_id ?? ''),
        actor: req.user!,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/courier/jobs', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    const org = await getOrgForOwner(req.user!)
    if (!org) return res.json({ deliveries: [] })
    const rows = await listDispatchDeliveries({})
    const serialized = []
    for (const row of rows) {
      if (row.assignedOrgId !== org.id && row.status !== 'pending_dispatch') continue
      if (row.status === 'pending_dispatch' && !orgCanSeePendingJob(row, org.orgType)) continue
      serialized.push(await getDeliveryForViewer(row.id, req.user!))
    }
    return res.json({ deliveries: serialized })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/courier/earnings.csv', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    const org = await getOrgForOwner(req.user!)
    const rows = org
      ? await db
          .select()
          .from(courierPayoutLedger)
          .where(eq(courierPayoutLedger.orgId, org.id))
          .orderBy(desc(courierPayoutLedger.createdAt))
      : []
    const csv = [
      'id,delivery_id,gross_cents,platform_fee_cents,net_cents,status',
      ...rows.map((row) =>
        [row.id, row.deliveryId, row.grossCents, row.platformFeeCents, row.netCents, row.status].join(','),
      ),
    ].join('\n')
    res.setHeader('Content-Type', 'text/csv')
    res.setHeader('Content-Disposition', 'attachment; filename="courier-earnings.csv"')
    return res.send(csv)
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/courier/earnings', requireCourierOwner, async (req: AuthRequest, res) => {
  try {
    const org = await getOrgForOwner(req.user!)
    if (!org) return res.json({ payouts: [] })
    const rows = await db
      .select()
      .from(courierPayoutLedger)
      .where(eq(courierPayoutLedger.orgId, org.id))
      .orderBy(desc(courierPayoutLedger.createdAt))
    return res.json({
      payouts: rows.map((row) => ({
        id: row.id,
        delivery_id: row.deliveryId,
        gross_cents: row.grossCents,
        platform_fee_cents: row.platformFeeCents,
        net_cents: row.netCents,
        status: row.status,
      })),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/bearer/me', requireBearer, async (req: AuthRequest, res) => {
  try {
    const { getBearerForUser, bearerToDict } = await import('../services/bearerService.js')
    const bearer = await getBearerForUser(req.user!)
    return res.json({ bearer: bearer ? bearerToDict(bearer) : null })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/documents', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json({
      documents: await addBearerDocument(req.user!, String(req.body?.doc_type ?? ''), String(req.body?.object_key ?? '')),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/online', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json({
      bearer: await setBearerOnline(req.user!, Boolean(req.body?.online), {
        lat: req.body?.lat,
        lng: req.body?.lng,
        parish: req.body?.parish,
        vehicle_id: req.body?.vehicle_id,
      }),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/bearer/jobs', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json({ deliveries: await listAssigned(req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/bearer/jobs/open', requireBearer, async (req: AuthRequest, res) => {
  try {
    await releaseExpiredInternalPriority()
    return res.json({ deliveries: await listOpenJobsForBearer(req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/jobs/:deliveryId/claim', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json(await claimDelivery(req.user!, routeParam(req.params.deliveryId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/jobs/:deliveryId/status', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json(await advanceBearerStatus(req.user!, routeParam(req.params.deliveryId), req.body?.status))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/jobs/:deliveryId/scan', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json(await scanFreightPickup(req.user!, routeParam(req.params.deliveryId), String(req.body?.code ?? '')))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/jobs/:deliveryId/exception', requireBearer, async (req: AuthRequest, res) => {
  try {
    const { markDeliveryException } = await import('../services/deliveryJobService.js')
    return res.json(await markDeliveryException(req.user!, routeParam(req.params.deliveryId), String(req.body?.reason ?? '')))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/jobs/:deliveryId/pod', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json(await verifyPodAndComplete(req.user!, routeParam(req.params.deliveryId), String(req.body?.code ?? '')))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/bearer/jobs/:deliveryId/gps', requireBearer, async (req: AuthRequest, res) => {
  try {
    return res.json(await updateBearerGps(req.user!, routeParam(req.params.deliveryId), Number(req.body?.lat), Number(req.body?.lng)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/bearer/vehicles', requireBearer, async (req: AuthRequest, res) => {
  try {
    const { getBearerForUser } = await import('../services/bearerService.js')
    const bearer = await getBearerForUser(req.user!)
    if (!bearer) return res.json({ vehicles: [] })
    const rows = await db.select().from(courierVehicles).where(eq(courierVehicles.orgId, bearer.orgId))
    return res.json({
      vehicles: rows.map((vehicle) => ({
        id: vehicle.id,
        vehicle_type: vehicle.vehicleType,
        plate_number: vehicle.plateNumber,
        make: vehicle.make,
        color: vehicle.color,
      })),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/me/deliveries/quote', requireCustomer, async (req: AuthRequest, res) => {
  try {
    return res.json(await quoteCustomerDelivery(req.body ?? {}))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/me/deliveries', requireCustomer, async (req: AuthRequest, res) => {
  try {
    return res.status(201).json({ delivery: await createCustomerDelivery(req.user!, req.body ?? {}, clientIp(req)) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/me/deliveries/freight-handoff', requireCustomer, async (req: AuthRequest, res) => {
  try {
    return res.status(201).json({ delivery: await createFreightHandoff(req.user!, req.body ?? {}, clientIp(req)) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/me/deliveries', requireCustomer, async (req: AuthRequest, res) => {
  try {
    return res.json({ deliveries: await listCustomerDeliveries(req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/me/deliveries/:deliveryId', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json({ delivery: await getDeliveryForViewer(routeParam(req.params.deliveryId), req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/me/deliveries/:deliveryId/cancel', requireCustomer, async (req: AuthRequest, res) => {
  try {
    return res.json(await cancelDelivery(req.user!, routeParam(req.params.deliveryId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/me/boss-lookup/:bossId', requireCustomer, async (req: AuthRequest, res) => {
  try {
    return res.json(await lookupBossRecipient(routeParam(req.params.bossId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/deliveries/:deliveryId/stream', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  const deliveryId = routeParam(req.params.deliveryId)
  try {
    await getDeliveryForViewer(deliveryId, req.user!)
  } catch (err) {
    return handleRouteError(res, err)
  }
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()
  const last = lastRoomPayload(deliveryRoom(deliveryId))
  if (last) res.write(`data: ${JSON.stringify(last)}\n\n`)
  const unsubscribe = subscribeRoom(deliveryRoom(deliveryId), (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`)
  })
  req.on('close', unsubscribe)
})

deliveriesRouter.get('/dispatch/stream', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  if (!['admin', 'courier_owner'].includes(req.user!.role)) {
    return res.status(403).json({ error: 'You don’t have access to do that.' })
  }
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.flushHeaders?.()
  const unsubscribe = subscribeRoom(dispatchRoom(), (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`)
  })
  req.on('close', unsubscribe)
})

deliveriesRouter.post('/webhooks/delivery-capture', async (req, res) => {
  const raw = String((req as typeof req & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {}))
  if (!hmacValid(raw, String(req.headers['x-delivery-signature'] ?? ''))) {
    return res.status(401).json({ error: 'Invalid signature' })
  }
  try {
    const deliveryId = String(req.body?.delivery_id ?? '')
    const { finalizeDeliveryCapture } = await import('../services/deliveryJobService.js')
    return res.json(await finalizeDeliveryCapture(deliveryId))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/settings/local-delivery', requireAdmin, async (_req, res) => {
  try {
    return res.json(await getLocalDeliverySettings())
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.patch('/admin/settings/local-delivery', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json(await setLocalDeliveryEnabled(Boolean(req.body?.enabled), req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/delivery-fees', requireAdmin, async (_req, res) => {
  try {
    return res.json({ rules: await listFeeRules() })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.patch('/admin/delivery-fees/:tier', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json({ rule: await updateFeeRule(routeParam(req.params.tier), req.body ?? {}, req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/courier-orgs', requireAdmin, async (req, res) => {
  try {
    return res.json({ orgs: await listCourierOrgsForAdmin(String(req.query.status ?? '') || undefined) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/courier-orgs/:orgId/review', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json({
      org: await reviewCourierOrg(
        routeParam(req.params.orgId),
        req.body?.action,
        req.body?.reason,
        req.user!,
      ),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/kyc', requireAdmin, async (_req, res) => {
  try {
    return res.json({ bearers: await listPendingKyc() })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/bearers/:bearerId/kyc', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json({ bearer: await reviewBearerKyc(routeParam(req.params.bearerId), req.body?.action, req.body?.reason) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/internal-drivers', requireAdmin, async (_req, res) => {
  try {
    return res.json({ bearers: await listInternalDrivers() })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/internal-drivers/invites', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.status(201).json(await inviteBearer(req.user!, req.body ?? {}, { internal: true }))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.patch('/admin/bearers/:bearerId', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json({ bearer: await setBearerStatus(req.user!, routeParam(req.params.bearerId), req.body?.status) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/deliveries', requireAdmin, async (req: AuthRequest, res) => {
  try {
    await releaseExpiredInternalPriority()
    const rows = await listDispatchDeliveries({
      status: req.query.status as string | undefined,
      vehicle: req.query.vehicle as string | undefined,
      speed: req.query.speed as string | undefined,
      parish: req.query.parish as string | undefined,
      q: req.query.q as string | undefined,
      review: req.query.review as string | undefined,
    })
    const serialized = []
    for (const row of rows) serialized.push(await getDeliveryForViewer(row.id, req.user!))
    return res.json({ deliveries: serialized })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/deliveries/:deliveryId/assign', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json(
      await assignDelivery({
        deliveryId: routeParam(req.params.deliveryId),
        bearerId: String(req.body?.bearer_id ?? ''),
        actor: req.user!,
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/deliveries/:deliveryId/adjust', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const updated = await adjustDeliveryCost({
      deliveryId: routeParam(req.params.deliveryId),
      amountCents: Number(req.body?.amount_cents),
      reason: String(req.body?.reason ?? ''),
      admin: req.user!,
    })
    return res.json({ delivery: await getDeliveryForViewer(updated.id, req.user!) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/deliveries/scope-bulk', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const ids = Array.isArray(req.body?.delivery_ids) ? req.body.delivery_ids.map(String) : []
    const scope = String(req.body?.dispatch_scope ?? '')
    const deliveries = []
    for (const id of ids) deliveries.push(await setDispatchScope(id, scope, req.user!))
    return res.json({ deliveries })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/deliveries/:deliveryId/photo-review', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { reviewDeliveryPhoto } = await import('../services/deliveryJobService.js')
    return res.json({
      delivery: await reviewDeliveryPhoto(routeParam(req.params.deliveryId), Boolean(req.body?.approved), req.user!),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/deliveries/:deliveryId/scope', requireAdmin, async (req: AuthRequest, res) => {
  try {
    return res.json({
      delivery: await setDispatchScope(routeParam(req.params.deliveryId), String(req.body?.dispatch_scope ?? ''), req.user!),
    })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/deliveries/:deliveryId/capture', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { finalizeDeliveryCapture } = await import('../services/deliveryJobService.js')
    return res.json(await finalizeDeliveryCapture(routeParam(req.params.deliveryId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/fleet', requireAdmin, async (_req, res) => {
  try {
    const rows = await db.select().from(bearers).orderBy(desc(bearers.lastSeenAt))
    const { bearerToDict } = await import('../services/bearerService.js')
    return res.json({ bearers: rows.map(bearerToDict) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/metrics', requireAdmin, async (_req, res) => {
  try {
    const { deliveryOpsMetrics } = await import('../services/deliveryJobService.js')
    return res.json(await deliveryOpsMetrics())
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.get('/admin/payouts', requireAdmin, async (_req, res) => {
  try {
    const rows = await db.select().from(courierPayoutLedger).orderBy(desc(courierPayoutLedger.createdAt)).limit(200)
    return res.json({ payouts: rows })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

deliveriesRouter.post('/admin/payouts/:payoutId/settle', requireAdmin, async (req, res) => {
  try {
    await db
      .update(courierPayoutLedger)
      .set({ status: 'settled', settledAt: new Date() })
      .where(eq(courierPayoutLedger.id, routeParam(req.params.payoutId)))
    return res.json({ ok: true })
  } catch (err) {
    return handleRouteError(res, err)
  }
})
