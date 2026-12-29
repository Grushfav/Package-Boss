import { Router } from 'express'
import { handleRouteError } from '../lib/errors.js'
import { jwtOptional, type AuthRequest } from '../middleware/auth.js'
import { assertGeoAllowed, getClientIp } from '../services/rateLimitService.js'
import {
  assertCoord,
  fetchTileXyz,
  fetchTileJson,
  geocode,
  publicMapStyle,
  quoteRoute,
  reverseGeocode,
} from '../services/geoService.js'

export const geoRouter = Router()

geoRouter.get('/geo/search', jwtOptional, async (req: AuthRequest, res) => {
  try {
    assertGeoAllowed(getClientIp(req))
    return res.json(await geocode(String(req.query.q ?? ''), Number(req.query.limit ?? 5)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

geoRouter.get('/geo/reverse', jwtOptional, async (req: AuthRequest, res) => {
  try {
    assertGeoAllowed(getClientIp(req))
    const coords = assertCoord(req.query.lat, req.query.lng)
    return res.json(await reverseGeocode(coords.lat, coords.lng, Number(req.query.radius ?? 3000)))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

geoRouter.get('/geo/route', jwtOptional, async (req: AuthRequest, res) => {
  try {
    assertGeoAllowed(getClientIp(req))
    const start = assertCoord(req.query.start_lat, req.query.start_lng)
    const end = assertCoord(req.query.end_lat, req.query.end_lng)
    return res.json(await quoteRoute(start, end, String(req.query.vehicle ?? 'car')))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

geoRouter.get('/geo/style', async (_req, res) => {
  try {
    const tileJson = await fetchTileJson()
    return res.json(publicMapStyle(tileJson))
  } catch (err) {
    return handleRouteError(res, err)
  }
})

geoRouter.get('/geo/tiles/:z/:x/:y', async (req, res) => {
  try {
    const y = String(req.params.y ?? '').replace(/\.mvt$/i, '')
    const tile = await fetchTileXyz(String(req.params.z), String(req.params.x), y)
    res.setHeader('Content-Type', tile.contentType)
    res.setHeader('Cache-Control', 'public, max-age=300')
    return res.send(tile.body)
  } catch (err) {
    return handleRouteError(res, err)
  }
})
