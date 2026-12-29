import { Router } from 'express'
import { jwtRequired, requireAuth, type AuthRequest } from '../middleware/auth.js'
import { handleRouteError } from '../lib/errors.js'
import {
  addWalletFunds,
  commerceSummary,
  listNotifications,
  markNotificationsRead,
} from '../services/commerceService.js'

export const commerceRouter = Router()

commerceRouter.get('/me/commerce', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(await commerceSummary(req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

commerceRouter.post('/me/wallet/top-ups', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(await addWalletFunds(req.user!, Number(req.body?.amount_jmd ?? 0)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

commerceRouter.get('/me/notifications', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json({ notifications: await listNotifications(req.user!, 30) })
  } catch (err) {
    return handleRouteError(res, err)
  }
})

commerceRouter.post('/me/notifications/read', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    await markNotificationsRead(req.user!)
    return res.json({ ok: true })
  } catch (err) {
    return handleRouteError(res, err)
  }
})
