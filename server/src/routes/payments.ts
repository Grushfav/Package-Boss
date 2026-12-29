import { Router } from 'express'
import { jwtRequired, requireAuth, type AuthRequest } from '../middleware/auth.js'
import { handleRouteError } from '../lib/errors.js'
import { routeParam } from '../lib/routeParams.js'
import {
  chargeSavedCard,
  completeCardSetup,
  confirmAttempt,
  createCheckoutSession,
  dimePublicConfig,
  disableSavedCard,
  getAttemptStatus,
  listSavedCards,
  startCardSetup,
  verifyCardSetup,
} from '../services/dimePaymentService.js'

export const paymentsRouter = Router()

function clientIp(req: AuthRequest): string {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]!.trim()
  }
  return req.ip || '127.0.0.1'
}

paymentsRouter.get('/me/payments/config', jwtRequired, requireAuth, (_req, res) => {
  return res.json(dimePublicConfig())
})

paymentsRouter.post('/me/payments/checkout-session', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  const packageIds = req.body?.package_ids ?? []
  if (!Array.isArray(packageIds)) return res.status(400).json({ error: 'package_ids must be an array' })
  try {
    return res.json(await createCheckoutSession(req.user!, packageIds))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

paymentsRouter.get('/me/payments/attempts/:attemptId', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(await getAttemptStatus(req.user!, routeParam(req.params.attemptId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

paymentsRouter.post(
  '/me/payments/attempts/:attemptId/confirm',
  jwtRequired,
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      return res.json(await confirmAttempt(req.user!, routeParam(req.params.attemptId)))
    } catch (err) {
      return handleRouteError(res, err)
    }
  },
)

paymentsRouter.post('/me/payments/saved-card', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  const packageIds = req.body?.package_ids ?? []
  const cardId = String(req.body?.card_id ?? '')
  if (!Array.isArray(packageIds)) return res.status(400).json({ error: 'package_ids must be an array' })
  if (!cardId) return res.status(400).json({ error: 'card_id is required' })
  try {
    return res.json(
      await chargeSavedCard(req.user!, {
        packageIds,
        cardId,
        ipAddress: clientIp(req),
      }),
    )
  } catch (err) {
    return handleRouteError(res, err)
  }
})

paymentsRouter.get('/me/cards', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(await listSavedCards(req.user!))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

paymentsRouter.post('/me/cards/setup', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.status(201).json(await startCardSetup(req.user!, req.body?.consent))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

paymentsRouter.post(
  '/me/cards/setup/:requestId/complete',
  jwtRequired,
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      return res.json(await completeCardSetup(req.user!, routeParam(req.params.requestId)))
    } catch (err) {
      return handleRouteError(res, err)
    }
  },
)

paymentsRouter.post(
  '/me/cards/setup/:requestId/verify',
  jwtRequired,
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      return res.json(
        await verifyCardSetup(req.user!, routeParam(req.params.requestId), req.body?.value),
      )
    } catch (err) {
      return handleRouteError(res, err)
    }
  },
)

paymentsRouter.delete('/me/cards/:cardId', jwtRequired, requireAuth, async (req: AuthRequest, res) => {
  try {
    return res.json(await disableSavedCard(req.user!, routeParam(req.params.cardId)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})
