import { config, geoConfigured } from '../config.js'
import { AppError } from '../lib/errors.js'

const GEO_BASE = 'https://devlabsja.com/apiv1'
const TILE_BASE = 'https://maps.devlabsja.com'

function requireGeo() {
  if (!geoConfigured()) throw new AppError('Location search is not configured.', 503)
}

async function geoGet(path: string, params: Record<string, string>) {
  requireGeo()
  const url = new URL(`${GEO_BASE}${path}`)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${config.devlabsjaApiKey}` },
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) {
    throw new AppError('Location search is unavailable. Place the pin on the map instead.', 502)
  }
  return response.json()
}

export function assertCoord(lat: unknown, lng: unknown): { lat: number; lng: number } {
  const latitude = Number(lat)
  const longitude = Number(lng)
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new AppError('Enter a valid latitude.')
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new AppError('Enter a valid longitude.')
  }
  return { lat: latitude, lng: longitude }
}

export async function geocode(query: string, limit = 5) {
  const q = query.trim()
  if (q.length < 2) throw new AppError('Enter a place name or address.')
  return geoGet('/geocode', { q, limit: String(Math.min(Math.max(limit, 1), 20)) })
}

export async function reverseGeocode(lat: number, lng: number, radius = 3000) {
  return geoGet('/reverse-geocode', {
    lat: String(lat),
    lng: String(lng),
    radius: String(Math.min(Math.max(radius, 1), 20000)),
  })
}

export async function routeBetween(
  start: { lat: number; lng: number },
  end: { lat: number; lng: number },
  costing: 'auto' | 'bicycle' = 'auto',
) {
  return geoGet('/route', {
    start_lat: String(start.lat),
    start_lng: String(start.lng),
    end_lat: String(end.lat),
    end_lng: String(end.lng),
    costing,
  }) as Promise<Record<string, unknown>>
}

export function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)))
}

export async function quoteRoute(
  start: { lat: number; lng: number },
  end: { lat: number; lng: number },
  vehicle: string,
) {
  const costing = vehicle === 'bike' ? 'bicycle' : 'auto'
  try {
    const route = await routeBetween(start, end, costing)
    const distance = Number(route.distanceMeters ?? route.distance_meters ?? route.totalDistanceMeters ?? 0)
    const duration = Number(route.durationSeconds ?? route.duration_seconds ?? route.totalDurationSeconds ?? 0)
    if (distance > 0) {
      return {
        distance_meters: Math.round(distance),
        duration_seconds: Math.round(duration || distance / 8),
        geometry: route.geometry ?? route.geojson ?? null,
      }
    }
  } catch {
    // Fall back to straight-line distance when routing is unavailable.
  }
  const distance = haversineMeters(start, end)
  return {
    distance_meters: distance,
    duration_seconds: Math.round(distance / (vehicle === 'bike' ? 6 : 8)),
    geometry: null,
  }
}

let cachedTileJson: Record<string, unknown> | null = null

function stripTileSecrets(url: string) {
  try {
    const parsed = new URL(url)
    parsed.searchParams.delete('key')
    parsed.searchParams.delete('api_key')
    parsed.searchParams.delete('access_token')
    return parsed.toString()
  } catch {
    return url.replace(/([?&])(key|api_key|access_token)=[^&]*/g, '$1').replace(/[?&]$/, '')
  }
}

export async function fetchTileJson() {
  if (!config.devlabsjaTileApiKey) throw new AppError('Map tiles are not configured.', 503)
  if (cachedTileJson) return cachedTileJson
  const response = await fetch(`${TILE_BASE}/api`, {
    headers: { Authorization: `Bearer ${config.devlabsjaTileApiKey}` },
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new AppError('Map tiles are unavailable.', 502)
  cachedTileJson = (await response.json()) as Record<string, unknown>
  return cachedTileJson
}

async function fetchTileUrl(url: string) {
  const headers = { Authorization: `Bearer ${config.devlabsjaTileApiKey}` }
  let response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) })
  if (!response.ok && config.devlabsjaTileApiKey) {
    const keyed = new URL(url)
    keyed.searchParams.set('key', config.devlabsjaTileApiKey)
    response = await fetch(keyed, { signal: AbortSignal.timeout(12000) })
  }
  if (!response.ok) throw new AppError('Map tile request failed.', 502)
  return {
    contentType: response.headers.get('content-type') || 'application/vnd.mapbox-vector-tile',
    body: Buffer.from(await response.arrayBuffer()),
  }
}

export async function fetchTile(path: string) {
  if (!config.devlabsjaTileApiKey) throw new AppError('Map tiles are not configured.', 503)
  const url = path.startsWith('http') ? path : `${TILE_BASE}${path.startsWith('/') ? path : `/${path}`}`
  return fetchTileUrl(url)
}

export async function fetchTileXyz(z: string, x: string, y: string) {
  const tileJson = await fetchTileJson()
  const template = Array.isArray(tileJson.tiles) ? String(tileJson.tiles[0] ?? '') : ''
  const resolved = (template || `${TILE_BASE}/map/{z}/{x}/{y}.mvt`)
    .replaceAll('{z}', z)
    .replaceAll('{x}', x)
    .replaceAll('{y}', y)
  return fetchTileUrl(resolved)
}

export function publicMapStyle(tileJson: Record<string, unknown>) {
  return {
    version: 8,
    name: 'Package Boss',
    sources: {
      basemap: {
        type: 'vector',
        tiles: ['/api/geo/tiles/{z}/{x}/{y}'],
        minzoom: tileJson.minzoom ?? 0,
        maxzoom: tileJson.maxzoom ?? 15,
        attribution: String(tileJson.attribution ?? 'DevLabsJa · OpenStreetMap'),
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#dbe4ee' } },
      { id: 'earth', type: 'fill', source: 'basemap', 'source-layer': 'earth', paint: { 'fill-color': '#e8eef4' } },
      { id: 'landcover', type: 'fill', source: 'basemap', 'source-layer': 'landcover', paint: { 'fill-color': '#d5e4c8', 'fill-opacity': 0.7 } },
      { id: 'landuse', type: 'fill', source: 'basemap', 'source-layer': 'landuse', paint: { 'fill-color': '#dfe8d4', 'fill-opacity': 0.55 } },
      { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': '#9ec9e8' } },
      { id: 'buildings', type: 'fill', source: 'basemap', 'source-layer': 'buildings', paint: { 'fill-color': '#c9d3de', 'fill-opacity': 0.8 } },
      {
        id: 'roads',
        type: 'line',
        source: 'basemap',
        'source-layer': 'roads',
        paint: { 'line-color': '#ffffff', 'line-width': 1.4 },
      },
      {
        id: 'boundaries',
        type: 'line',
        source: 'basemap',
        'source-layer': 'boundaries',
        paint: { 'line-color': '#94a3b8', 'line-width': 0.8, 'line-dasharray': [2, 2] },
      },
    ],
    attribution: 'DevLabsJa · OpenStreetMap',
  }
}

export { stripTileSecrets }
