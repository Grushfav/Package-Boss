import { useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap, MapMouseEvent, Marker } from 'maplibre-gl'
import { fetchMapStyle } from '../../api/geo'

export interface MapPin {
  id?: string
  lat: number
  lng: number
  color?: string
  label?: string
  selected?: boolean
}

interface DeliveryMapProps {
  pins?: MapPin[]
  center?: { lat: number; lng: number }
  driver?: { lat: number; lng: number } | null
  interactive?: boolean
  onPick?: (coords: { lat: number; lng: number }) => void
  onPinSelect?: (id: string) => void
  className?: string
}

const JAMAICA = { lat: 18.0179, lng: -76.8099 }

const FALLBACK_STYLE = {
  version: 8,
  name: 'OpenStreetMap',
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
      maxzoom: 19,
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
}

function validCoord(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

export function DeliveryMap({
  pins = [],
  center,
  driver,
  interactive = false,
  onPick,
  onPinSelect,
  className = 'h-64',
}: DeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<Marker[]>([])
  const markerCtorRef = useRef<typeof Marker | null>(null)
  const onPickRef = useRef(onPick)
  const onPinSelectRef = useRef(onPinSelect)
  const [error, setError] = useState('')
  const [mapReady, setMapReady] = useState(false)
  const [usingFallback, setUsingFallback] = useState(false)

  useEffect(() => {
    onPickRef.current = onPick
    onPinSelectRef.current = onPinSelect
  }, [onPick, onPinSelect])

  useEffect(() => {
    if (!containerRef.current) return
    let cancelled = false
    let map: MapLibreMap | null = null

    void Promise.all([
      fetchMapStyle().catch(() => null),
      import('maplibre-gl'),
      import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ])
      .then(([style, maplibre, worker]) => {
        if (cancelled || !containerRef.current) return
        maplibre.setWorkerUrl(worker.default)
        markerCtorRef.current = maplibre.Marker
        const origin = window.location.origin
        let resolvedStyle: ConstructorParameters<typeof maplibre.Map>[0]['style'] = FALLBACK_STYLE as ConstructorParameters<
          typeof maplibre.Map
        >[0]['style']
        if (style) {
          const sources = style.sources as { basemap?: { tiles?: string[] } }
          if (sources?.basemap?.tiles) {
            sources.basemap.tiles = sources.basemap.tiles.map((tile) =>
              tile.startsWith('http') ? tile : `${origin}${tile}`,
            )
          }
          resolvedStyle = style as ConstructorParameters<typeof maplibre.Map>[0]['style']
        } else {
          setUsingFallback(true)
        }

        map = new maplibre.Map({
          container: containerRef.current,
          style: resolvedStyle,
          center: [center?.lng ?? JAMAICA.lng, center?.lat ?? JAMAICA.lat],
          zoom: 12,
        })
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')
        if (interactive) {
          map.on('click', (event: MapMouseEvent) =>
            onPickRef.current?.({ lat: event.lngLat.lat, lng: event.lngLat.lng }),
          )
        }

        let tileErrors = 0
        map.on('error', (event) => {
          const message = event.error instanceof Error ? event.error.message : ''
          if (/tile|ajax|failed/i.test(message)) {
            tileErrors += 1
            if (tileErrors >= 3 && map && !cancelled) {
              map.setStyle(FALLBACK_STYLE as never)
              setUsingFallback(true)
              setError('')
            }
            return
          }
          if (!cancelled && message) setError(message)
        })
        map.on('load', () => {
          if (cancelled || !map) return
          map.resize()
          setMapReady(true)
        })
        mapRef.current = map
      })
      .catch(() => setError('The map could not start. You can still search or enter an address.'))

    const observer = new ResizeObserver(() => mapRef.current?.resize())
    if (containerRef.current) observer.observe(containerRef.current)

    return () => {
      cancelled = true
      observer.disconnect()
      markersRef.current.forEach((marker) => marker.remove())
      map?.remove()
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

    const all = pins.filter((pin) => validCoord(pin.lat, pin.lng))
    if (driver && validCoord(driver.lat, driver.lng)) {
      all.push({ ...driver, color: '#22c55e', label: 'Driver' })
    }

    for (const pin of all) {
      const marker = new MarkerCtor({ color: pin.color ?? '#eab308', scale: pin.selected ? 1.25 : 1 })
        .setLngLat([pin.lng, pin.lat])
        .addTo(map)
      if (pin.label) marker.getElement().setAttribute('title', pin.label)
      if (pin.id) {
        marker.getElement().style.cursor = 'pointer'
        marker.getElement().addEventListener('click', (event) => {
          event.stopPropagation()
          onPinSelectRef.current?.(pin.id!)
        })
      }
      markersRef.current.push(marker)
    }

    if (all.length === 1) {
      map.easeTo({ center: [all[0].lng, all[0].lat], duration: 400 })
    } else if (all.length > 1) {
      const lngs = all.map((pin) => pin.lng)
      const lats = all.map((pin) => pin.lat)
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 64, maxZoom: 14, duration: 400 },
      )
    }
  }, [pins, driver, mapReady])

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-border bg-[#dbe4ee] ${className}`}>
      <div ref={containerRef} className="h-full w-full" role="application" aria-label="Delivery map" />
      {usingFallback && !error && (
        <p className="pointer-events-none absolute bottom-8 left-3 rounded-lg bg-black/70 px-2 py-1 text-[11px] text-white">
          Showing OpenStreetMap
        </p>
      )}
      {error && (
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/70 px-3 py-2 text-xs text-white">{error}</p>
      )}
    </div>
  )
}
