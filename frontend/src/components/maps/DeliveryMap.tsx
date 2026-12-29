import { useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap, MapMouseEvent, Marker } from 'maplibre-gl'
import { fetchMapStyle } from '../../api/geo'

export interface MapPin {
  lat: number
  lng: number
  color?: string
  label?: string
}

interface DeliveryMapProps {
  pins?: MapPin[]
  center?: { lat: number; lng: number }
  driver?: { lat: number; lng: number } | null
  interactive?: boolean
  onPick?: (coords: { lat: number; lng: number }) => void
  className?: string
}

const JAMAICA = { lat: 18.0179, lng: -76.8099 }

export function DeliveryMap({
  pins = [],
  center,
  driver,
  interactive = false,
  onPick,
  className = 'h-64',
}: DeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<Marker[]>([])
  const markerCtorRef = useRef<typeof Marker | null>(null)
  const onPickRef = useRef(onPick)
  const [error, setError] = useState('')
  const [mapReady, setMapReady] = useState(false)

  onPickRef.current = onPick

  useEffect(() => {
    if (!containerRef.current) return
    let cancelled = false
    void Promise.all([
      fetchMapStyle(),
      import('maplibre-gl'),
      import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ])
      .then(([style, maplibre, worker]) => {
        if (cancelled || !containerRef.current) return
        maplibre.setWorkerUrl(worker.default)
        markerCtorRef.current = maplibre.Marker
        const origin = window.location.origin
        const sources = style.sources as { basemap?: { tiles?: string[] } }
        if (sources?.basemap?.tiles) {
          sources.basemap.tiles = sources.basemap.tiles.map((tile) =>
            tile.startsWith('http') ? tile : `${origin}${tile}`,
          )
        }
        const map = new maplibre.Map({
          container: containerRef.current,
          style: style as ConstructorParameters<typeof maplibre.Map>[0]['style'],
          center: [center?.lng ?? JAMAICA.lng, center?.lat ?? JAMAICA.lat],
          zoom: 12,
        })
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')
        if (interactive) {
          map.on('click', (event: MapMouseEvent) => onPickRef.current?.({ lat: event.lngLat.lat, lng: event.lngLat.lng }))
        }
        map.on('error', (event) => {
          const message = event.error instanceof Error ? event.error.message : 'Map failed to load.'
          if (!cancelled) setError(message)
        })
        map.on('load', () => {
          if (!cancelled) setMapReady(true)
        })
        mapRef.current = map
      })
      .catch(() => setError('Map tiles are unavailable. Search or drop a pin using coordinates.'))
    return () => {
      cancelled = true
      markersRef.current.forEach((marker) => marker.remove())
      mapRef.current?.remove()
      mapRef.current = null
      setMapReady(false)
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const MarkerCtor = markerCtorRef.current
    if (!map || !mapReady || !MarkerCtor) return
    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []
    const all = [...pins]
    if (driver) all.push({ ...driver, color: '#22c55e', label: 'Driver' })
    for (const pin of all) {
      const marker = new MarkerCtor({ color: pin.color ?? '#eab308' })
        .setLngLat([pin.lng, pin.lat])
        .addTo(map)
      markersRef.current.push(marker)
    }
    if (all[0]) map.easeTo({ center: [all[0].lng, all[0].lat], duration: 400 })
  }, [pins, driver, mapReady])

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-border ${className}`}>
      <div ref={containerRef} className="h-full w-full" />
      {error && (
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/70 px-3 py-2 text-xs text-white">{error}</p>
      )}
    </div>
  )
}
