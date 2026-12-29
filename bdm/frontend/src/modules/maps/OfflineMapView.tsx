import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { ArrowLeft, ArrowUpRight, Compass, Crosshair, LocateFixed, MapPin, Minus, Phone, Plus, Route as RouteIcon, X } from 'lucide-react'

maplibregl.setWorkerUrl(maplibreWorkerUrl)
import type { Shop } from '../../shared/models'
import { ensureOfflinePmtilesProtocol } from './protocol'
import {
  activeStepProgress,
  bearingDeg,
  compassLabel,
  formatAge,
  formatDistance,
  formatEta,
  haversineM,
  nearestOnPolyline,
  routeOffline,
  splitPolylineAt,
  straightFallbackRoute,
} from './router'
import {
  fetchOnlineRoute,
  getBeatRoutes,
  getPref,
  getStoredGraph,
  listInstalledPacks,
  openLocalTilesFile,
  setPref,
  type CachedGpsFix,
  type RoadGraph,
  type StoredRoute,
} from './store'

const GOOD_GPS_ACCURACY_M = 45
const REJOIN_LINE_M = 45
const REROUTE_OFF_ROUTE_M = 65
const REROUTE_CONSECUTIVE_FIXES = 2
const REROUTE_COOLDOWN_MS = 8000

export type LastVisitFix = {
  lat: number
  lng: number
  accuracy: number
  captured: string
  label: string
}

function buildRoadsGeoJson(graph?: RoadGraph) {
  if (!graph) return { type: 'FeatureCollection' as const, features: [] }
  return {
    type: 'FeatureCollection' as const,
    features: graph.lines.map((line) => ({
      type: 'Feature' as const,
      properties: { name: line.n, highway: line.h, rank: line.r },
      geometry: { type: 'LineString' as const, coordinates: line.c },
    })),
  }
}

export function OfflineMapView({
  target,
  stops,
  allShops,
  today,
  online,
  territory,
  lastVisitFix = null,
  close,
  startVisit,
}: {
  target: Shop
  stops: Shop[]
  allShops: Shop[]
  today: string
  online: boolean
  territory: string
  lastVisitFix?: LastVisitFix | null
  close: () => void
  startVisit: (shop: Shop) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const gpsMarkerRef = useRef<maplibregl.Marker | null>(null)
  const anchorMarkerRef = useRef<maplibregl.Marker | null>(null)
  const reroutingRef = useRef(false)
  const anchorModeRef = useRef(false)
  const offRouteCountRef = useRef(0)
  const lastAutoRerouteAtRef = useRef(0)
  const lastSavedGpsAtRef = useRef(0)

  const [activeShop, setActiveShop] = useState<Shop>(target)
  const [graph, setGraph] = useState<RoadGraph | null>(null)
  const [beatRoutes, setBeatRoutes] = useState<Record<string, StoredRoute>>({})
  const [hasTiles, setHasTiles] = useState(false)
  const [packId, setPackId] = useState('')
  const [ready, setReady] = useState(false)
  const [gpsPos, setGpsPos] = useState<{ lat: number; lng: number; accuracy: number } | null>(null)
  const [gpsError, setGpsError] = useState('')
  const [gpsWaitExpired, setGpsWaitExpired] = useState(false)
  const [lastGoodGps, setLastGoodGps] = useState<CachedGpsFix | null>(null)
  const [anchor, setAnchor] = useState<[number, number] | null>(null)
  const [anchorLabel, setAnchorLabel] = useState('')
  const [anchorMode, setAnchorMode] = useState(false)
  const [route, setRoute] = useState<StoredRoute | null>(null)
  const [rerouting, setRerouting] = useState(false)
  const [showSteps, setShowSteps] = useState(false)
  const [followGps, setFollowGps] = useState(true)

  const origin: [number, number] | null = anchor ?? (gpsPos ? [gpsPos.lat, gpsPos.lng] : null)
  const destPin = activeShop.pin
  const activeStopIndex = stops.findIndex((s) => s.code === activeShop.code)
  const prevBeatStop = activeStopIndex > 0 && stops[activeStopIndex - 1]?.pin ? stops[activeStopIndex - 1] : null
  const weakGps = Boolean(gpsPos && gpsPos.accuracy > GOOD_GPS_ACCURACY_M && !anchor)

  const slug = territory.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  useEffect(() => {
    anchorModeRef.current = anchorMode
  }, [anchorMode])

  // Keep map control buttons dynamically positioned above the bottom sheet
  useEffect(() => {
    const bottom = bottomRef.current
    const shell = shellRef.current
    if (!bottom || !shell) return
    const sync = () => shell.style.setProperty('--omap-bottom-h', `${Math.ceil(bottom.getBoundingClientRect().height)}px`)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(bottom)
    return () => observer.disconnect()
  }, [])

  // Load local map assets (tiles + road graph + precomputed beat routes)
  useEffect(() => {
    let alive = true
    async function load() {
      const packs = await listInstalledPacks()
      const candidate = packs.find((p) => p.kind === 'beat' && p.day === today) ||
        packs.find((p) => p.packId === slug) ||
        packs[0]
      const chosenId = candidate?.packId || slug
      const [localGraph, tilesFile, cachedRoutes, cachedFix] = await Promise.all([
        getStoredGraph(chosenId),
        openLocalTilesFile(chosenId),
        getBeatRoutes(today),
        getPref<CachedGpsFix>('lastGoodGpsFix'),
      ])
      if (!alive) return
      setPackId(chosenId)
      setGraph(localGraph || null)
      setHasTiles(Boolean(tilesFile && tilesFile.size > 0))
      setBeatRoutes(cachedRoutes)
      if (cachedFix && Number.isFinite(cachedFix.lat) && Number.isFinite(cachedFix.lng)) {
        setLastGoodGps(cachedFix)
      }
      setReady(true)
    }
    void load()
    return () => { alive = false }
  }, [today, slug])

  // Watch live GPS and cache last-good fix for offline/no-GPS start anchor
  useEffect(() => {
    const waitTimer = window.setTimeout(() => setGpsWaitExpired(true), 2500)
    if (!navigator.geolocation) {
      setGpsError('GPS unavailable on this device')
      setGpsWaitExpired(true)
      return () => window.clearTimeout(waitTimer)
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const nextFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }
        setGpsPos(nextFix)
        setGpsError('')
        if (nextFix.accuracy <= GOOD_GPS_ACCURACY_M) {
          const now = Date.now()
          if (now - lastSavedGpsAtRef.current >= 5000) {
            lastSavedGpsAtRef.current = now
            const cached: CachedGpsFix = { ...nextFix, savedAt: new Date(now).toISOString() }
            setLastGoodGps(cached)
            void setPref('lastGoodGpsFix', cached)
          }
        }
      },
      (err) => {
        setGpsError(err.code === 1 ? 'Location permission denied' : 'GPS signal unavailable')
        setGpsWaitExpired(true)
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    )
    return () => {
      window.clearTimeout(waitTimer)
      navigator.geolocation.clearWatch(id)
    }
  }, [])

  // Initialize MapLibre once local assets are checked
  useEffect(() => {
    if (!ready || !containerRef.current || mapRef.current) return
    ensureOfflinePmtilesProtocol(maplibregl)
    const centerPin = activeShop.pin || allShops.find((s) => s.pin)?.pin || [10.96, 78.08]
    const sources: maplibregl.StyleSpecification['sources'] = {
      roads: { type: 'geojson', data: buildRoadsGeoJson(graph || undefined) },
      passedRouteLine: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      routeLine: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      rejoinLine: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    }
    const layers: maplibregl.StyleSpecification['layers'] = [
      { id: 'bg', type: 'background', paint: { 'background-color': '#f2f1f8' } },
    ]
    if (hasTiles && packId) {
      sources.pm = {
        type: 'vector',
        tiles: [`offline-pmtiles://${packId}/{z}/{x}/{y}.pbf`],
        maxzoom: 15,
      }
      layers.push(
        { id: 'pm-water', type: 'fill', source: 'pm', 'source-layer': 'water', paint: { 'fill-color': '#cce0f7' } },
        { id: 'pm-land', type: 'fill', source: 'pm', 'source-layer': 'landuse', paint: { 'fill-color': '#e7f1e8' } },
        { id: 'pm-bldg', type: 'fill', source: 'pm', 'source-layer': 'buildings', paint: { 'fill-color': '#e4e1ef' } },
        {
          id: 'pm-roads', type: 'line', source: 'pm', 'source-layer': 'roads',
          paint: {
            'line-color': '#ffffff',
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 8],
          },
        },
      )
    }
    // Crisp OSM road network layers from local graph (always sharp offline!)
    layers.push(
      {
        id: 'roads-minor-casing', type: 'line', source: 'roads',
        filter: ['>=', ['get', 'rank'], 3],
        paint: { 'line-color': '#dcd8ea', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 5.5] },
      },
      {
        id: 'roads-minor', type: 'line', source: 'roads',
        filter: ['>=', ['get', 'rank'], 3],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.7, 15, 4] },
      },
      {
        id: 'roads-major-casing', type: 'line', source: 'roads',
        filter: ['<=', ['get', 'rank'], 2],
        paint: { 'line-color': '#cfc6ec', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 15, 9] },
      },
      {
        id: 'roads-major', type: 'line', source: 'roads',
        filter: ['<=', ['get', 'rank'], 2],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fff8e8', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 15, 7] },
      },
      {
        id: 'passed-route-core', type: 'line', source: 'passedRouteLine',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#9a96ab', 'line-width': 4.5, 'line-opacity': 0.72, 'line-dasharray': [1.5, 1.5] },
      },
      {
        id: 'rejoin-line', type: 'line', source: 'rejoinLine',
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#f59e0b', 'line-width': 3.5, 'line-dasharray': [2, 2] },
      },
      {
        id: 'route-casing', type: 'line', source: 'routeLine',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 10, 'line-opacity': 0.95 },
      },
      {
        id: 'route-core', type: 'line', source: 'routeLine',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#6041cf', 'line-width': 5.5 },
      },
    )

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: { version: 8, sources, layers },
      center: [centerPin[1], centerPin[0]],
      zoom: 14,
      maxZoom: 18,
      attributionControl: false,
      fadeDuration: 0,
    })

    map.on('dragstart', () => setFollowGps(false))
    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (!anchorModeRef.current) return
      setAnchor([e.lngLat.lat, e.lngLat.lng])
      setAnchorLabel('Map pin')
      setAnchorMode(false)
      setFollowGps(false)
      offRouteCountRef.current = 0
    })

    mapRef.current = map
    return () => {
      markersRef.current.forEach((m) => m.remove())
      markersRef.current = []
      gpsMarkerRef.current?.remove()
      anchorMarkerRef.current?.remove()
      map.remove()
      mapRef.current = null
    }
  }, [ready, graph, hasTiles, packId])

  // Render outlet markers
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    markersRef.current.forEach((m) => m.remove())
    markersRef.current = []
    const stopSet = new Map(stops.map((s, i) => [s.code, i + 1]))
    const visible = allShops.filter((s) => s.pin && (s.code === activeShop.code || stopSet.has(s.code)))
    for (const shop of visible) {
      const el = document.createElement('button')
      el.type = 'button'
      const isTarget = shop.code === activeShop.code
      const stopNum = stopSet.get(shop.code)
      el.className = 'omap-pin' + (isTarget ? ' target' : stopNum ? ' stop' : '')
      el.textContent = stopNum ? String(stopNum) : '•'
      el.title = shop.name
      el.setAttribute('aria-label', shop.name)
      el.onclick = () => setActiveShop(shop)
      markersRef.current.push(
        new maplibregl.Marker({ element: el }).setLngLat([shop.pin![1], shop.pin![0]]).addTo(map),
      )
    }
  }, [ready, stops, allShops, activeShop])

  // Render live GPS marker (reflects weak signal >45 m)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !gpsPos) return
    if (!gpsMarkerRef.current) {
      const el = document.createElement('div')
      el.className = 'omap-gps-dot' + (gpsPos.accuracy > GOOD_GPS_ACCURACY_M ? ' weak' : '')
      el.title = 'Your location'
      gpsMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([gpsPos.lng, gpsPos.lat])
        .addTo(map)
    } else {
      gpsMarkerRef.current.getElement().className =
        'omap-gps-dot' + (gpsPos.accuracy > GOOD_GPS_ACCURACY_M ? ' weak' : '')
      gpsMarkerRef.current.setLngLat([gpsPos.lng, gpsPos.lat])
    }
    if (followGps && !anchor) {
      map.easeTo({ center: [gpsPos.lng, gpsPos.lat], duration: 350 })
    }
  }, [gpsPos, followGps, anchor])

  // Render manual anchor marker (when GPS fails)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    anchorMarkerRef.current?.remove()
    anchorMarkerRef.current = null
    if (!anchor) return
    const el = document.createElement('div')
    el.className = 'omap-anchor-dot'
    el.title = 'Manual start point'
    anchorMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([anchor[1], anchor[0]])
      .addTo(map)
  }, [anchor])

  function applyAnchor(pin: [number, number], label: string) {
    setAnchor(pin)
    setAnchorLabel(label)
    setAnchorMode(false)
    setFollowGps(false)
    offRouteCountRef.current = 0
    const map = mapRef.current
    if (map && destPin) {
      const bounds = new maplibregl.LngLatBounds()
      bounds.extend([pin[1], pin[0]])
      bounds.extend([destPin[1], destPin[0]])
      map.fitBounds(bounds, { padding: { top: 96, bottom: 220, left: 48, right: 48 }, maxZoom: 16, duration: 400 })
    }
  }

  // Compute optimal route (online OSRM -> cached beat route -> offline A* -> straight fallback)
  async function computeRoute(fromPt: [number, number], destShop: Shop) {
    if (!destShop.pin || reroutingRef.current) return
    reroutingRef.current = true
    offRouteCountRef.current = 0
    setRerouting(true)
    try {
      if (online) {
        try {
          const live = await fetchOnlineRoute(fromPt, destShop.pin)
          setRoute(live)
          return
        } catch { /* Fall back seamlessly offline */ }
      }
      if (graph) {
        const off = routeOffline(graph, fromPt, destShop.pin)
        if (off) {
          setRoute(off)
          return
        }
      }
      setRoute(straightFallbackRoute(fromPt, destShop.pin))
    } finally {
      reroutingRef.current = false
      setRerouting(false)
    }
  }

  // Initial route on target change or first origin
  useEffect(() => {
    if (!destPin) return
    // Check precomputed consecutive beat route first when no live GPS yet
    if (!origin) {
      if (activeStopIndex > 0) {
        const pre = beatRoutes[`${stops[activeStopIndex - 1].code}->${activeShop.code}`]
        if (pre) { setRoute(pre); return }
      }
      setRoute(null)
      return
    }
    void computeRoute(origin, activeShop)
  }, [activeShop.code, anchor?.[0], anchor?.[1], Boolean(origin), graph !== null, online])

  // Automatic off-route detection & redirection (accuracy <= 45 m, 2 consecutive fixes, >= 8 s cooldown)
  const deviation = useMemo(() => {
    if (!origin || !route || route.coordinates.length < 2) return null
    return nearestOnPolyline(origin, route.coordinates)
  }, [origin?.[0], origin?.[1], route])

  useEffect(() => {
    if (anchor || !gpsPos || !destPin || !route || reroutingRef.current) return
    if (route.source === 'straight' || gpsPos.accuracy > GOOD_GPS_ACCURACY_M) {
      offRouteCountRef.current = 0
      return
    }
    const dev = nearestOnPolyline([gpsPos.lat, gpsPos.lng], route.coordinates)
    if (dev.distanceM <= REROUTE_OFF_ROUTE_M) {
      offRouteCountRef.current = 0
      return
    }
    offRouteCountRef.current += 1
    const now = Date.now()
    if (
      offRouteCountRef.current >= REROUTE_CONSECUTIVE_FIXES &&
      now - lastAutoRerouteAtRef.current >= REROUTE_COOLDOWN_MS
    ) {
      lastAutoRerouteAtRef.current = now
      offRouteCountRef.current = 0
      void computeRoute([gpsPos.lat, gpsPos.lng], activeShop)
    }
  }, [gpsPos?.lat, gpsPos?.lng, gpsPos?.accuracy, anchor, activeShop.code, route])

  // Update MapLibre remaining/passed route & rejoin GeoJSON sources (never gate on isStyleLoaded after initial load)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const update = () => {
      const src = map.getSource('routeLine') as maplibregl.GeoJSONSource | undefined
      const passedSrc = map.getSource('passedRouteLine') as maplibregl.GeoJSONSource | undefined
      const rejoin = map.getSource('rejoinLine') as maplibregl.GeoJSONSource | undefined
      if (!src && !passedSrc && !rejoin) return false
      const empty = { type: 'FeatureCollection' as const, features: [] }
      if (route && route.coordinates.length >= 2) {
        if (origin && deviation && route.source !== 'straight') {
          const { passed, remaining } = splitPolylineAt(route.coordinates, deviation)
          src?.setData(
            remaining.length >= 2
              ? {
                  type: 'FeatureCollection',
                  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: remaining } }],
                }
              : empty,
          )
          passedSrc?.setData(
            passed.length >= 2
              ? {
                  type: 'FeatureCollection',
                  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: passed } }],
                }
              : empty,
          )
        } else {
          src?.setData({
            type: 'FeatureCollection',
            features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.coordinates } }],
          })
          passedSrc?.setData(empty)
        }
      } else {
        src?.setData(empty)
        passedSrc?.setData(empty)
      }
      if (rejoin) {
        rejoin.setData(
          origin && deviation && deviation.distanceM > REJOIN_LINE_M
            ? {
                type: 'FeatureCollection',
                features: [{
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'LineString',
                    coordinates: [[origin[1], origin[0]], [deviation.point[1], deviation.point[0]]],
                  },
                }],
              }
            : empty,
        )
      }
      return true
    }
    if (!update()) {
      const onStyle = () => { void update() }
      map.once('styledata', onStyle)
      return () => { map.off('styledata', onStyle) }
    }
  }, [route, deviation, origin])

  // Fit bounds when switching shop and no live follow
  useEffect(() => {
    const map = mapRef.current
    if (!map || !destPin) return
    if (origin) {
      const bounds = new maplibregl.LngLatBounds()
      bounds.extend([origin[1], origin[0]])
      bounds.extend([destPin[1], destPin[0]])
      map.fitBounds(bounds, { padding: { top: 96, bottom: 200, left: 48, right: 48 }, maxZoom: 16, duration: 400 })
    } else {
      map.easeTo({ center: [destPin[1], destPin[0]], zoom: 15, duration: 350 })
    }
  }, [activeShop.code])

  const straightDist = origin && destPin ? haversineM(origin, destPin) : null
  const displayDist = deviation ? deviation.remainingM : route ? route.distance_m : straightDist
  const displayEta = displayDist != null ? displayDist / 6.94 : null
  const stepProg = useMemo(
    () => (route ? activeStepProgress(origin, route, deviation) : { index: 0, step: null, nextTurnDistanceM: null }),
    [route, origin?.[0], origin?.[1], deviation?.index, deviation?.remainingM],
  )
  const nextStep = stepProg.step
  const headingDir = origin && destPin ? compassLabel(bearingDeg(origin, destPin)) : ''
  const routeBadge =
    anchor
      ? 'Manual start'
      : !route
        ? 'No route yet'
        : route.source === 'osrm'
          ? 'Road route'
          : route.source === 'offline-graph'
            ? 'Offline road route'
            : 'Direct bearing'
  const showAnchorSuggestions =
    !anchor &&
    (gpsError || gpsWaitExpired) &&
    (!gpsPos || gpsPos.accuracy > GOOD_GPS_ACCURACY_M) &&
    Boolean(lastVisitFix || lastGoodGps || prevBeatStop?.pin)

  return (
    <div ref={shellRef} className="omap-shell" role="dialog" aria-label={`Offline map for ${activeShop.name}`}>
      <div ref={containerRef} className={'omap-canvas' + (anchorMode ? ' anchoring' : '')} />

      <div className="omap-top">
        <button type="button" className="omap-icon-btn" aria-label="Close map" onClick={close}>
          <ArrowLeft size={20} />
        </button>
        <div className="omap-top-info">
          <strong>{activeShop.name}</strong>
          <small>
            {displayDist != null ? `${formatDistance(displayDist)} · ~${formatEta(displayEta || 0)}` : activeShop.territory || territory}
            {!online ? ' · Offline' : ''}
            {rerouting ? ' · Re-routing…' : ''}
          </small>
        </div>
        <span className={'badge ' + (anchor || !route || route.source === 'straight' ? 'amber' : 'green')}>
          {routeBadge}
        </span>
      </div>

      {anchorMode && (
        <div className="omap-banner" role="status">
          Tap your current street or junction on the map.
          <button type="button" aria-label="Cancel choosing a start point" onClick={() => setAnchorMode(false)}><X size={15} /></button>
        </div>
      )}
      {!anchorMode && anchor && (
        <div className="omap-banner warn" role="status">
          Manual start · {anchorLabel || 'Custom pin'} (GPS off)
          <button
            type="button"
            aria-label="Clear manual start"
            onClick={() => {
              setAnchor(null)
              setAnchorLabel('')
              setFollowGps(true)
              offRouteCountRef.current = 0
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {!anchorMode && !anchor && weakGps && (
        <div className="omap-banner warn" role="status">
          Weak GPS (±{Math.round(gpsPos!.accuracy)} m) · Auto-reroute paused until signal improves.
        </div>
      )}
      {!anchorMode && !anchor && !weakGps && gpsError && (
        <div className="omap-banner warn" role="status">
          <span>{gpsError} · Tap <Crosshair size={13} /> or pick a start point below.</span>
        </div>
      )}
      {!anchorMode && !anchor && !weakGps && !gpsError && !graph && !hasTiles && ready && (
        <div className="omap-banner warn" role="status">
          Area map not installed yet — showing direct route & coordinates.
        </div>
      )}

      <div className="omap-controls">
        <button type="button" className="omap-icon-btn" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
          <Plus size={19} />
        </button>
        <button type="button" className="omap-icon-btn" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
          <Minus size={19} />
        </button>
        <button
          type="button"
          className={'omap-icon-btn' + (followGps && !anchor ? ' active' : '')}
          aria-label="Center on my GPS"
          aria-pressed={followGps&&!anchor}
          onClick={() => {
            setAnchor(null)
            setAnchorLabel('')
            setFollowGps(true)
            offRouteCountRef.current = 0
            if (gpsPos) mapRef.current?.easeTo({ center: [gpsPos.lng, gpsPos.lat], zoom: 16 })
            else if (destPin) mapRef.current?.easeTo({ center: [destPin[1], destPin[0]], zoom: 15 })
          }}
        >
          <LocateFixed size={19} />
        </button>
        <button
          type="button"
          className={'omap-icon-btn' + (anchorMode || anchor ? ' active' : '')}
          aria-label="Set my start point on map (no GPS)"
          aria-pressed={anchorMode||!!anchor}
          title="Set start point manually"
          onClick={() => setAnchorMode((v) => !v)}
        >
          <Crosshair size={19} />
        </button>
      </div>

      <div ref={bottomRef} className="omap-bottom card">
        {nextStep ? (
          <button type="button" className="omap-cue" aria-expanded={showSteps} onClick={() => setShowSteps((v) => !v)}>
            <RouteIcon size={18} />
            <span>
              <strong>{nextStep.text}</strong>
              <small>
                {stepProg.nextTurnDistanceM != null && stepProg.nextTurnDistanceM > 0
                  ? `In ${formatDistance(stepProg.nextTurnDistanceM)} · `
                  : origin && destPin
                    ? `Heading ${headingDir} · `
                    : ''}
                Step {stepProg.index + 1} of {route?.steps.length || 0} · {showSteps?'Hide steps':'Show steps'}
              </small>
            </span>
          </button>
        ) : (
          <div className="omap-cue">
            <Compass size={18} />
            <span>
              <strong>{activeShop.pin ? `${activeShop.pin[0].toFixed(5)}, ${activeShop.pin[1].toFixed(5)}` : 'Pin unavailable'}</strong>
              <small>{gpsError ? 'Pick a saved start below or tap crosshair' : 'Waiting for location fix…'}</small>
            </span>
          </div>
        )}

        {showAnchorSuggestions && (
          <div className="omap-anchor-suggestions" role="group" aria-label="Start from saved location">
            {lastVisitFix && (
              <button
                type="button"
                onClick={() => applyAnchor([lastVisitFix.lat, lastVisitFix.lng], 'Last visit')}
              >
                Last visit · {formatAge(lastVisitFix.captured)}
              </button>
            )}
            {lastGoodGps && (
              <button
                type="button"
                onClick={() => applyAnchor([lastGoodGps.lat, lastGoodGps.lng], 'Last GPS')}
              >
                Last GPS · {formatAge(lastGoodGps.savedAt)}
              </button>
            )}
            {prevBeatStop?.pin && (
              <button
                type="button"
                onClick={() => applyAnchor(prevBeatStop.pin!, 'Prev stop')}
              >
                Prev stop · {prevBeatStop.name}
              </button>
            )}
          </div>
        )}

        {showSteps && route && (
          <ol className="omap-steps">
            {route.steps.map((step, i) => (
              <li
                key={i}
                className={i < stepProg.index ? 'done' : i === stepProg.index ? 'current' : ''}
              >
                <span>{step.text}</span>
                {step.distance_m > 0 && <small>{formatDistance(step.distance_m)}</small>}
              </li>
            ))}
          </ol>
        )}

        {stops.length > 1 && (
          <div className="omap-stops">
            {stops.map((s, i) => (
              <button
                key={s.code}
                type="button"
                className={s.code === activeShop.code ? 'active' : ''}
                onClick={() => setActiveShop(s)}
              >
                {i + 1}. {s.name}
              </button>
            ))}
          </div>
        )}

        <div className="omap-actions">
          <button type="button" className="primary" onClick={() => { close(); startVisit(activeShop) }}>
            Start visit <ArrowUpRight size={16} />
          </button>
          {activeShop.phone && (
            <a className="button" href={`tel:+91${activeShop.phone}`}>
              <Phone size={16} /> Call
            </a>
          )}
          {destPin && (
            <a className="button" href={`geo:${destPin[0]},${destPin[1]}?q=${destPin[0]},${destPin[1]}(${encodeURIComponent(activeShop.name)})`}>
              <MapPin size={16} /> Map app
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
