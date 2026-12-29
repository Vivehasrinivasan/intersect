import type { RoadGraph, RouteStep, StoredRoute } from './store'

export function haversineM(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180
  const dLat = (b[0] - a[0]) * r
  const dLng = (b[1] - a[1]) * r
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, s)))
}

export function bearingDeg(from: [number, number], to: [number, number]): number {
  const r = Math.PI / 180
  const y = Math.sin((to[1] - from[1]) * r) * Math.cos(to[0] * r)
  const x =
    Math.cos(from[0] * r) * Math.sin(to[0] * r) -
    Math.sin(from[0] * r) * Math.cos(to[0] * r) * Math.cos((to[1] - from[1]) * r)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

export function compassLabel(deg: number): string {
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
  return dirs[Math.round(deg / 45) % 8]
}

export function formatDistance(metres: number): string {
  if (metres >= 1000) return `${(metres / 1000).toFixed(1)} km`
  return `${Math.round(metres)} m`
}

export function formatEta(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60))
  if (mins >= 60) {
    const h = Math.floor(mins / 60)
    const m = mins % 60
    return m ? `${h} hr ${m} min` : `${h} hr`
  }
  return `${mins} min`
}

export type PolylineNearest = {
  distanceM: number
  point: [number, number]
  index: number
  remainingM: number
}

export function formatAge(isoOrMs: string | number): string {
  const ts = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs)
  if (!Number.isFinite(ts)) return ''
  const secs = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (secs < 60) return 'just now'
  const mins = Math.round(secs / 60)
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs} hr ago`
  const days = Math.round(hrs / 24)
  return `${days}d ago`
}

/** Find nearest point along a [lng, lat][] polyline and its distance in metres from pos ([lat, lng]). */
export function nearestOnPolyline(
  pos: [number, number],
  coords: [number, number][],
): PolylineNearest {
  if (coords.length < 2) {
    const pt: [number, number] = coords[0] ? [coords[0][1], coords[0][0]] : pos
    return { distanceM: haversineM(pos, pt), point: pt, index: 0, remainingM: 0 }
  }
  let bestDist = Infinity
  let bestPt: [number, number] = [coords[0][1], coords[0][0]]
  let bestIdx = 0
  const cosLat = Math.cos((pos[0] * Math.PI) / 180)
  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i][0] * cosLat
    const ay = coords[i][1]
    const bx = coords[i + 1][0] * cosLat
    const by = coords[i + 1][1]
    const px = pos[1] * cosLat
    const py = pos[0]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
    const projLat = ay + t * dy
    const projLng = (ax + t * dx) / (cosLat || 1)
    const d = haversineM(pos, [projLat, projLng])
    if (d < bestDist) {
      bestDist = d
      bestPt = [projLat, projLng]
      bestIdx = i
    }
  }
  let remainingM = haversineM(bestPt, [coords[bestIdx + 1][1], coords[bestIdx + 1][0]])
  for (let i = bestIdx + 1; i < coords.length - 1; i++) {
    remainingM += haversineM([coords[i][1], coords[i][0]], [coords[i + 1][1], coords[i + 1][0]])
  }
  return { distanceM: bestDist, point: bestPt, index: bestIdx, remainingM }
}

/** Split active route polyline into muted passed trail and active remaining route. */
export function splitPolylineAt(
  coords: [number, number][],
  nearest: PolylineNearest,
): { passed: [number, number][]; remaining: [number, number][] } {
  if (coords.length < 2) return { passed: [], remaining: coords }
  const splitPt: [number, number] = [nearest.point[1], nearest.point[0]]
  const passed: [number, number][] = coords.slice(0, nearest.index + 1)
  const lastPassed = passed[passed.length - 1]
  if (!lastPassed || haversineM([lastPassed[1], lastPassed[0]], nearest.point) > 1) {
    passed.push(splitPt)
  }
  const remaining: [number, number][] = [splitPt]
  const nextVert = coords[nearest.index + 1]
  if (nextVert && haversineM(nearest.point, [nextVert[1], nextVert[0]]) > 1) {
    remaining.push(...coords.slice(nearest.index + 1))
  } else {
    remaining.push(...coords.slice(nearest.index + 2))
  }
  return {
    passed: passed.length >= 2 ? passed : [],
    remaining: remaining.length >= 2 ? remaining : [],
  }
}

const stepVertexCache = new WeakMap<StoredRoute, number[]>()

function getStepVertexIndices(route: StoredRoute): number[] {
  const cached = stepVertexCache.get(route)
  if (cached) return cached
  const coords = route.coordinates
  const indices: number[] = []
  let searchFrom = 0
  for (let i = 0; i < route.steps.length; i++) {
    const loc = route.steps[i].location
    if (i === route.steps.length - 1 && coords.length) {
      indices.push(coords.length - 1)
      continue
    }
    if (!loc || !coords.length) {
      indices.push(searchFrom)
      continue
    }
    let bestIdx = searchFrom
    let bestDist = Infinity
    for (let j = searchFrom; j < coords.length; j++) {
      const d = haversineM(loc, [coords[j][1], coords[j][0]])
      if (d < bestDist) {
        bestDist = d
        bestIdx = j
      }
      if (d < 15) break
    }
    indices.push(bestIdx)
    searchFrom = bestIdx
  }
  stepVertexCache.set(route, indices)
  return indices
}

function polylineDistanceBetween(
  coords: [number, number][],
  fromPt: [number, number],
  fromSegIdx: number,
  toVertexIdx: number,
): number {
  if (toVertexIdx <= fromSegIdx || coords.length < 2) return 0
  let total = haversineM(fromPt, [coords[fromSegIdx + 1][1], coords[fromSegIdx + 1][0]])
  for (let i = fromSegIdx + 1; i < Math.min(toVertexIdx, coords.length - 1); i++) {
    total += haversineM([coords[i][1], coords[i][0]], [coords[i + 1][1], coords[i + 1][0]])
  }
  return total
}

/** Auto-advance turn cue as the rep moves along the route polyline. */
export function activeStepProgress(
  origin: [number, number] | null,
  route: StoredRoute,
  nearest: PolylineNearest | null,
): { index: number; step: RouteStep | null; nextTurnDistanceM: number | null } {
  const steps = route.steps
  if (!steps.length) return { index: 0, step: null, nextTurnDistanceM: null }
  if (!origin || !nearest || route.coordinates.length < 2) {
    return { index: 0, step: steps[0], nextTurnDistanceM: steps[0].distance_m || nearest?.remainingM || null }
  }
  if (steps.length === 1 || nearest.remainingM <= 30) {
    const last = steps.length - 1
    return { index: last, step: steps[last], nextTurnDistanceM: nearest.remainingM }
  }
  const indices = getStepVertexIndices(route)
  // Pick the next upcoming turn maneuver ahead of the rep (starting from step 1 when route has >1 step)
  let activeIdx = steps.length - 1
  for (let i = 1; i < steps.length; i++) {
    if (indices[i] > nearest.index) {
      const distAhead = polylineDistanceBetween(route.coordinates, nearest.point, nearest.index, indices[i])
      if (distAhead > 18 || i === steps.length - 1) {
        activeIdx = i
        return { index: activeIdx, step: steps[activeIdx], nextTurnDistanceM: distAhead }
      }
    }
  }
  return { index: activeIdx, step: steps[activeIdx], nextTurnDistanceM: nearest.remainingM }
}

class MinHeap {
  private items: [number, number][] = []
  push(node: number, priority: number) {
    this.items.push([node, priority])
    let i = this.items.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.items[p][1] <= this.items[i][1]) break
      ;[this.items[p], this.items[i]] = [this.items[i], this.items[p]]
      i = p
    }
  }
  pop(): [number, number] | undefined {
    if (!this.items.length) return undefined
    const top = this.items[0]
    const last = this.items.pop()!
    if (this.items.length) {
      this.items[0] = last
      let i = 0
      while (true) {
        let s = i
        const l = i * 2 + 1
        const r = i * 2 + 2
        if (l < this.items.length && this.items[l][1] < this.items[s][1]) s = l
        if (r < this.items.length && this.items[r][1] < this.items[s][1]) s = r
        if (s === i) break
        ;[this.items[s], this.items[i]] = [this.items[i], this.items[s]]
        i = s
      }
    }
    return top
  }
  get size() {
    return this.items.length
  }
}

type AdjEdge = { to: number; dist: number; name: string }
const adjCache = new WeakMap<RoadGraph, AdjEdge[][]>()

function getAdjacency(graph: RoadGraph): AdjEdge[][] {
  let adj = adjCache.get(graph)
  if (adj) return adj
  adj = Array.from({ length: graph.nodes.length }, () => [])
  for (const [from, to, dist, name] of graph.edges) {
    if (adj[from]) adj[from].push({ to, dist, name })
  }
  adjCache.set(graph, adj)
  return adj
}

function nearestNode(point: [number, number], nodes: [number, number][]): { index: number; distM: number } {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < nodes.length; i++) {
    const dLat = nodes[i][0] - point[0]
    const dLng = nodes[i][1] - point[1]
    const rough = dLat * dLat + dLng * dLng
    if (rough < bestDist) {
      bestDist = rough
      best = i
    }
  }
  return { index: best, distM: haversineM(point, nodes[best]) }
}

/** Fast client-side A* optimal road routing on the offline OSM road graph. */
export function routeOffline(
  graph: RoadGraph,
  origin: [number, number],
  dest: [number, number],
): StoredRoute | null {
  if (!graph.nodes.length || !graph.edges.length) return null
  const start = nearestNode(origin, graph.nodes)
  const goal = nearestNode(dest, graph.nodes)
  if (start.distM > 5000 || goal.distM > 5000) return null

  const adj = getAdjacency(graph)
  const n = graph.nodes.length
  const gScore = new Float64Array(n)
  gScore.fill(Infinity)
  const prevNode = new Int32Array(n)
  prevNode.fill(-1)
  const prevRoad: string[] = new Array(n).fill('')
  const heap = new MinHeap()
  const goalPt = graph.nodes[goal.index]

  gScore[start.index] = 0
  heap.push(start.index, haversineM(graph.nodes[start.index], goalPt))

  let found = false
  let expanded = 0
  while (heap.size && expanded < 40000) {
    const [u] = heap.pop()!
    if (u === goal.index) { found = true; break }
    expanded++
    const neighbors = adj[u]
    for (let i = 0; i < neighbors.length; i++) {
      const e = neighbors[i]
      const tentative = gScore[u] + e.dist
      if (tentative < gScore[e.to]) {
        gScore[e.to] = tentative
        prevNode[e.to] = u
        prevRoad[e.to] = e.name
        heap.push(e.to, tentative + haversineM(graph.nodes[e.to], goalPt))
      }
    }
  }
  if (!found) return null

  const pathNodes: number[] = []
  const pathRoads: string[] = []
  let curr = goal.index
  while (curr !== -1) {
    pathNodes.push(curr)
    pathRoads.push(prevRoad[curr])
    curr = prevNode[curr]
  }
  pathNodes.reverse()
  pathRoads.reverse()

  const coordinates: [number, number][] = [[origin[1], origin[0]]]
  for (const idx of pathNodes) {
    coordinates.push([graph.nodes[idx][1], graph.nodes[idx][0]])
  }
  coordinates.push([dest[1], dest[0]])

  // Build concise visual steps (no voice)
  const steps: RouteStep[] = []
  let runDist = 0
  let runRoad = pathRoads[1] || ''
  let runStart: [number, number] = graph.nodes[pathNodes[0]]
  let prevDir = pathNodes.length > 1 ? bearingDeg(graph.nodes[pathNodes[0]], graph.nodes[pathNodes[1]]) : 0

  for (let i = 1; i < pathNodes.length; i++) {
    const a = graph.nodes[pathNodes[i - 1]]
    const b = graph.nodes[pathNodes[i]]
    const segM = haversineM(a, b)
    const road = pathRoads[i] || ''
    const dir = bearingDeg(a, b)
    let turnDelta = ((dir - prevDir + 540) % 360) - 180
    if (i > 1 && (road !== runRoad || Math.abs(turnDelta) > 55) && runDist > 40) {
      const turn = Math.abs(turnDelta) > 55 ? (turnDelta > 0 ? 'Turn right' : 'Turn left') : 'Continue'
      steps.push({
        text: runRoad ? `${turn} onto ${runRoad}` : `${turn} ${compassLabel(dir)}`,
        distance_m: Math.round(runDist),
        duration_s: Math.round(runDist / 6.94),
        road: runRoad,
        location: runStart,
      })
      runDist = segM
      runRoad = road
      runStart = a
    } else {
      runDist += segM
    }
    prevDir = dir
  }
  if (runDist > 20 || !steps.length) {
    steps.push({
      text: runRoad ? `Continue on ${runRoad}` : `Head ${compassLabel(prevDir)}`,
      distance_m: Math.round(runDist),
      duration_s: Math.round(runDist / 6.94),
      road: runRoad,
      location: runStart,
    })
  }
  steps.push({ text: 'Arrive at destination', distance_m: 0, duration_s: 0, road: '', location: dest })

  const totalM = Math.round(gScore[goal.index] + start.distM + goal.distM)
  return {
    source: 'offline-graph',
    distance_m: totalM,
    duration_s: Math.round(totalM / 6.94), // ~25 km/h city travel
    coordinates,
    steps,
  }
}

export function straightFallbackRoute(origin: [number, number], dest: [number, number]): StoredRoute {
  const distM = Math.round(haversineM(origin, dest))
  const durS = Math.round(distM / 6.94)
  const dir = compassLabel(bearingDeg(origin, dest))
  return {
    source: 'straight',
    distance_m: distM,
    duration_s: durS,
    coordinates: [
      [origin[1], origin[0]],
      [dest[1], dest[0]],
    ],
    steps: [
      { text: `Head ${dir} toward outlet (${formatDistance(distM)})`, distance_m: distM, duration_s: durS, road: '', location: origin },
      { text: 'Arrive at destination', distance_m: 0, duration_s: 0, road: '', location: dest },
    ],
  }
}
