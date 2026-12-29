import { openDB, type IDBPDatabase } from 'idb'

export type RoadLine = { c: [number, number][]; n: string; h: string; r: number }
export type RoadGraph = {
  territory: string
  bbox: [number, number, number, number]
  source: string
  nodes: [number, number][]
  edges: [number, number, number, string, number][]
  lines: RoadLine[]
}

export type RouteStep = {
  text: string
  distance_m: number
  duration_s: number
  road: string
  location: [number, number] | null
}

export type CachedGpsFix = {
  lat: number
  lng: number
  accuracy: number
  savedAt: string
}

export type StoredRoute = {
  source: 'osrm' | 'offline-graph' | 'straight'
  distance_m: number
  duration_s: number
  coordinates: [number, number][] // [lng, lat]
  steps: RouteStep[]
}

export type CatalogPack = {
  id: string
  territory: string
  label: string
  rep: string
  bbox: [number, number, number, number]
  pinnedOutlets: number
  hasTiles: boolean
  hasGraph: boolean
  tilesBytes: number
  graphBytes: number
  totalBytes: number
  tilesSha256: string
  version: number
}

export type InstalledPack = {
  id: string
  packId: string // underlying territory slug (e.g., "karur")
  kind: 'beat' | 'territory'
  label: string
  territory: string
  day?: string
  bbox: [number, number, number, number] | null
  stopCodes: string[]
  tilesBytes: number
  graphBytes: number
  routesBytes: number
  totalBytes: number
  hasTiles: boolean
  hasGraph: boolean
  hasRoutes: boolean
  updatedAt: string
}

export type BeatBundle = {
  day: string
  packId: string
  territory: string
  stopCodes: string[]
  stops: { code: string; name: string; pin: [number, number] }[]
  bbox: [number, number, number, number] | null
  routes: Record<string, StoredRoute>
  hasTiles: boolean
  hasGraph: boolean
  generatedAt: string
}

export type StorageBreakdown = {
  mapsTilesBytes: number
  graphsBytes: number
  routesBytes: number
  cacheShellBytes: number
  totalUsedBytes: number
  quotaBytes: number
  persisted: boolean
  packs: InstalledPack[]
}

const OPFS_DIR = 'intersect-offline-maps'
let dbPromise: Promise<IDBPDatabase> | null = null

function metaDb() {
  if (!dbPromise) {
    dbPromise = openDB('intersect-maps-meta', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('packs')) db.createObjectStore('packs', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('graphs')) db.createObjectStore('graphs')
        if (!db.objectStoreNames.contains('routes')) db.createObjectStore('routes')
        if (!db.objectStoreNames.contains('prefs')) db.createObjectStore('prefs')
      },
    })
  }
  return dbPromise
}

export function formatMapBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

export async function opfsSupported(): Promise<boolean> {
  return Boolean(navigator.storage?.getDirectory)
}

async function getMapsDir(create = true): Promise<FileSystemDirectoryHandle | null> {
  if (!navigator.storage?.getDirectory) return null
  try {
    const root = await navigator.storage.getDirectory()
    return await root.getDirectoryHandle(OPFS_DIR, { create })
  } catch {
    return null
  }
}

export async function openLocalTilesFile(packId: string): Promise<File | null> {
  const dir = await getMapsDir(false)
  if (!dir) return null
  try {
    const handle = await dir.getFileHandle(`${packId}.pmtiles`)
    return await handle.getFile()
  } catch {
    return null
  }
}

async function removeLocalTilesFile(packId: string) {
  const dir = await getMapsDir(false)
  if (!dir) return
  for (const name of [`${packId}.pmtiles`, `${packId}.pmtiles.part`]) {
    try { await dir.removeEntry(name) } catch { /* Already absent. */ }
  }
}

async function streamTilesToOpfs(
  packId: string,
  expectedBytes: number,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<number> {
  const dir = await getMapsDir(true)
  if (!dir) throw Error('Device offline file storage is unavailable on this browser.')
  const tempName = `${packId}.pmtiles.part`
  const finalName = `${packId}.pmtiles`
  const resp = await fetch(`/api/offline-maps/${encodeURIComponent(packId)}/tiles.pmtiles`, {
    cache: 'no-store',
    signal,
  })
  if (!resp.ok || !resp.body) throw Error('Could not download map tiles.')
  const total = Number(resp.headers.get('content-length')) || expectedBytes || 1
  const tempHandle = await dir.getFileHandle(tempName, { create: true })
  const writable = await tempHandle.createWritable()
  const reader = resp.body.getReader()
  let received = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      await writable.write(value)
      received += value.byteLength
      onProgress?.(Math.min(99, Math.round((received / total) * 100)))
    }
    await writable.close()
  } catch (err) {
    try { await writable.abort() } catch { /* Ignore abort error. */ }
    try { await dir.removeEntry(tempName) } catch { /* Ignore cleanup error. */ }
    throw err
  }
  // Copy into final handle (universal across Chromium & WebKit OPFS) then remove temp
  const savedTemp = await tempHandle.getFile()
  const finalHandle = await dir.getFileHandle(finalName, { create: true })
  const finalWritable = await finalHandle.createWritable()
  await finalWritable.write(await savedTemp.arrayBuffer())
  await finalWritable.close()
  try { await dir.removeEntry(tempName) } catch { /* Non-fatal */ }
  return savedTemp.size
}

export async function fetchCatalog(): Promise<{ currentPackId: string; packs: CatalogPack[] }> {
  const resp = await fetch('/api/offline-maps/catalog', { cache: 'no-store', signal: AbortSignal.timeout(12000) })
  if (!resp.ok) throw Error('Could not load offline map catalog.')
  return resp.json()
}

export async function fetchOnlineRoute(from: [number, number], to: [number, number], signal?: AbortSignal): Promise<StoredRoute> {
  const params = new URLSearchParams({
    from_lat: String(from[0]),
    from_lng: String(from[1]),
    to_lat: String(to[0]),
    to_lng: String(to[1]),
  })
  const resp = await fetch(`/api/offline-maps/route?${params}`, { cache: 'no-store', signal: signal ?? AbortSignal.timeout(7000) })
  if (!resp.ok) throw Error('Route service unavailable.')
  return resp.json()
}

export async function listInstalledPacks(): Promise<InstalledPack[]> {
  const db = await metaDb()
  const rows = (await db.getAll('packs')) as InstalledPack[]
  return rows.sort((a, b) => (a.kind === 'beat' ? -1 : b.kind === 'beat' ? 1 : a.label.localeCompare(b.label)))
}

export async function getInstalledPack(id: string): Promise<InstalledPack | undefined> {
  const db = await metaDb()
  return db.get('packs', id)
}

export async function getStoredGraph(packId: string): Promise<RoadGraph | undefined> {
  const db = await metaDb()
  return db.get('graphs', packId)
}

export async function getBeatRoutes(day: string): Promise<Record<string, StoredRoute>> {
  const db = await metaDb()
  return (await db.get('routes', day)) || {}
}

export async function getPref<T>(key: string): Promise<T | undefined> {
  const db = await metaDb()
  return db.get('prefs', key)
}

export async function setPref(key: string, value: unknown) {
  const db = await metaDb()
  await db.put('prefs', value, key)
}

export async function installTerritoryPack(
  info: CatalogPack,
  onProgress?: (pct: number, label: string) => void,
  signal?: AbortSignal,
): Promise<InstalledPack> {
  void navigator.storage?.persist?.().catch(() => false)
  let tilesBytes = 0
  let graphBytes = 0
  if (info.hasTiles) {
    onProgress?.(5, 'Downloading map tiles…')
    tilesBytes = await streamTilesToOpfs(info.id, info.tilesBytes, (p) => onProgress?.(Math.round(p * 0.7), 'Downloading map tiles…'), signal)
  }
  if (info.hasGraph) {
    onProgress?.(info.hasTiles ? 75 : 20, 'Downloading road network…')
    const resp = await fetch(`/api/offline-maps/${encodeURIComponent(info.id)}/graph.json`, { cache: 'no-store', signal })
    if (!resp.ok) throw Error('Could not download road network.')
    const text = await resp.text()
    graphBytes = new Blob([text]).size
    const graph: RoadGraph = JSON.parse(text)
    const db = await metaDb()
    await db.put('graphs', graph, info.id)
  }
  const saved: InstalledPack = {
    id: `territory:${info.id}`,
    packId: info.id,
    kind: 'territory',
    label: `${info.territory} area`,
    territory: info.territory,
    bbox: info.bbox,
    stopCodes: [],
    tilesBytes,
    graphBytes,
    routesBytes: 0,
    totalBytes: tilesBytes + graphBytes,
    hasTiles: tilesBytes > 0,
    hasGraph: graphBytes > 0,
    hasRoutes: false,
    updatedAt: new Date().toISOString(),
  }
  const db = await metaDb()
  await db.put('packs', saved)
  onProgress?.(100, 'Ready offline')
  return saved
}

export async function installBeatMapPack(
  day: string,
  onProgress?: (pct: number, label: string) => void,
  signal?: AbortSignal,
): Promise<InstalledPack> {
  void navigator.storage?.persist?.().catch(() => false)
  onProgress?.(10, "Preparing today's beat routes…")
  const bundleResp = await fetch(`/api/offline-maps/beat-bundle?day=${encodeURIComponent(day)}`, { cache: 'no-store', signal })
  if (!bundleResp.ok) throw Error("Could not prepare today's beat map.")
  const bundleText = await bundleResp.text()
  const bundle: BeatBundle = JSON.parse(bundleText)
  const routesBytes = new Blob([JSON.stringify(bundle.routes)]).size

  const db = await metaDb()
  await db.put('routes', bundle.routes, day)

  let tilesBytes = 0
  let graphBytes = 0
  const existingTiles = await openLocalTilesFile(bundle.packId)
  if (bundle.hasTiles) {
    if (existingTiles && existingTiles.size > 0) {
      tilesBytes = existingTiles.size
    } else {
      onProgress?.(35, 'Downloading map tiles…')
      tilesBytes = await streamTilesToOpfs(bundle.packId, 0, (p) => onProgress?.(35 + Math.round(p * 0.4), 'Downloading map tiles…'), signal)
    }
  }
  if (bundle.hasGraph) {
    const existingGraph = await db.get('graphs', bundle.packId)
    if (existingGraph) {
      graphBytes = new Blob([JSON.stringify(existingGraph)]).size
    } else {
      onProgress?.(78, 'Downloading road network…')
      const graphResp = await fetch(`/api/offline-maps/${encodeURIComponent(bundle.packId)}/graph.json`, { cache: 'no-store', signal })
      if (!graphResp.ok) throw Error('Could not download road network.')
      const graphText = await graphResp.text()
      graphBytes = new Blob([graphText]).size
      await db.put('graphs', JSON.parse(graphText), bundle.packId)
    }
  }

  const saved: InstalledPack = {
    id: `beat:${day}`,
    packId: bundle.packId,
    kind: 'beat',
    label: `Today's beat · ${bundle.territory}`,
    territory: bundle.territory,
    day,
    bbox: bundle.bbox,
    stopCodes: bundle.stopCodes,
    tilesBytes,
    graphBytes,
    routesBytes,
    totalBytes: tilesBytes + graphBytes + routesBytes,
    hasTiles: tilesBytes > 0,
    hasGraph: graphBytes > 0,
    hasRoutes: Object.keys(bundle.routes).length > 0,
    updatedAt: new Date().toISOString(),
  }
  await db.put('packs', saved)
  onProgress?.(100, 'Saved offline')
  return saved
}

export async function deleteInstalledPack(id: string) {
  const db = await metaDb()
  const target = (await db.get('packs', id)) as InstalledPack | undefined
  if (!target) return
  await db.delete('packs', id)
  if (target.kind === 'beat' && target.day) {
    await db.delete('routes', target.day)
  }
  // Only delete underlying shared tiles/graph files when no remaining pack references them
  const remaining = (await db.getAll('packs')) as InstalledPack[]
  const stillUsed = remaining.some((p) => p.packId === target.packId)
  if (!stillUsed) {
    await db.delete('graphs', target.packId)
    await removeLocalTilesFile(target.packId)
  }
}

export async function clearAllOfflineMaps() {
  const db = await metaDb()
  await db.clear('packs')
  await db.clear('graphs')
  await db.clear('routes')
  const dir = await getMapsDir(false)
  if (dir) {
    try {
      const root = await navigator.storage.getDirectory()
      await root.removeEntry(OPFS_DIR, { recursive: true })
    } catch { /* Already cleared. */ }
  }
}

/** Auto-erase previous-day beat packs & routes on day rollover. Never touches field data or pending visits. */
export async function cleanupExpiredBeatPacks(today: string): Promise<number> {
  const db = await metaDb()
  const all = (await db.getAll('packs')) as InstalledPack[]
  let removed = 0
  for (const pack of all) {
    if (pack.kind === 'beat' && pack.day && pack.day < today) {
      await deleteInstalledPack(pack.id)
      removed++
    }
  }
  const routeKeys = await db.getAllKeys('routes')
  for (const key of routeKeys) {
    if (typeof key === 'string' && key < today) {
      await db.delete('routes', key)
    }
  }
  return removed
}

async function estimateCacheShellBytes(): Promise<number> {
  if (!('caches' in window)) return 0
  try {
    let total = 0
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const req of await cache.keys()) {
        const res = await cache.match(req)
        if (!res) continue
        const len = Number(res.headers.get('content-length'))
        if (len > 0) total += len
        else total += (await res.clone().blob()).size
      }
    }
    return total
  } catch {
    return 0
  }
}

export async function getStorageBreakdown(): Promise<StorageBreakdown> {
  const packs = await listInstalledPacks()
  const seenTiles = new Set<string>()
  const seenGraphs = new Set<string>()
  let mapsTilesBytes = 0
  let graphsBytes = 0
  let routesBytes = 0
  for (const p of packs) {
    if (!seenTiles.has(p.packId)) { seenTiles.add(p.packId); mapsTilesBytes += p.tilesBytes }
    if (!seenGraphs.has(p.packId)) { seenGraphs.add(p.packId); graphsBytes += p.graphBytes }
    routesBytes += p.routesBytes
  }
  const [cacheShellBytes, estimate, persisted] = await Promise.all([
    estimateCacheShellBytes(),
    navigator.storage?.estimate?.().catch(() => ({ usage: 0, quota: 0 })) ?? Promise.resolve({ usage: 0, quota: 0 }),
    navigator.storage?.persisted?.().catch(() => false) ?? Promise.resolve(false),
  ])
  return {
    mapsTilesBytes,
    graphsBytes,
    routesBytes,
    cacheShellBytes,
    totalUsedBytes: estimate.usage || 0,
    quotaBytes: estimate.quota || 0,
    persisted,
    packs,
  }
}
