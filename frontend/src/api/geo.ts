import { api } from './client'

export interface GeoResult {
  name?: string
  street?: string
  city?: string
  parish?: string
  country?: string
  latitude: number
  longitude: number
  confidence?: number
  category?: string
  distanceMeters?: number
}

export async function searchPlaces(query: string): Promise<GeoResult[]> {
  const { data } = await api.get<{ results?: GeoResult[] }>('/geo/search', { params: { q: query, limit: 6 } })
  return data.results ?? []
}

export async function reversePlace(lat: number, lng: number): Promise<GeoResult[]> {
  const { data } = await api.get<{ results?: GeoResult[] }>('/geo/reverse', { params: { lat, lng } })
  return data.results ?? []
}

export async function fetchMapStyle(): Promise<Record<string, unknown>> {
  const { data } = await api.get<Record<string, unknown>>('/geo/style')
  return data
}

export function placeLabel(place: GeoResult): string {
  return [place.name, place.street, place.city, place.parish].filter(Boolean).join(', ')
}
