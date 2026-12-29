import type { NextFunction, Response } from 'express'
import { requireAuth, type AuthRequest } from './auth.js'

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      if (!roles.includes(req.user!.role)) {
        res.status(403).json({ error: 'You don’t have access to do that.' })
        return
      }
      next()
    })
  }
}

export const requireCourierOwner = requireRole('courier_owner', 'admin')
export const requireBearer = requireRole('bearer')
export const requireCustomer = requireRole('customer')
