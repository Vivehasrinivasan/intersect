import { PMTiles, type RangeResponse, type Source } from 'pmtiles'
import { openLocalTilesFile } from './store'

class OpfsPmtilesSource implements Source {
  constructor(private file: File, private key: string) {}
  getKey(): string {
    return this.key
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const slice = this.file.slice(offset, offset + length)
    return { data: await slice.arrayBuffer() }
  }
}

let registered = false
const instances = new Map<string, PMTiles>()

export function ensureOfflinePmtilesProtocol(maplibregl: typeof import('maplibre-gl')) {
  if (registered) return
  registered = true
  maplibregl.addProtocol('offline-pmtiles', async (params: { url: string }) => {
    // URL shape: offline-pmtiles://<packId>/<z>/<x>/<y>.pbf
    const stripped = params.url.replace(/^offline-pmtiles:\/\//, '')
    const parts = stripped.split('/')
    const packId = parts[0]
    const z = Number(parts[1])
    const x = Number(parts[2])
    const y = Number((parts[3] || '').replace(/\..*$/, ''))
    let pm = instances.get(packId)
    if (!pm) {
      const file = await openLocalTilesFile(packId)
      if (!file) throw Error('Offline map pack not installed')
      pm = new PMTiles(new OpfsPmtilesSource(file, `opfs:${packId}`))
      instances.set(packId, pm)
    }
    const tile = await pm.getZxy(z, x, y)
    if (!tile) return { data: new Uint8Array() }
    return { data: tile.data }
  })
}

export function resetOfflinePmtilesCache(packId?: string) {
  if (packId) instances.delete(packId)
  else instances.clear()
}
