import { useEffect, useState } from 'react'
import { HardDrive, Trash2 } from 'lucide-react'
import {
  clearAllOfflineMaps,
  deleteInstalledPack,
  formatMapBytes,
  getStorageBreakdown,
  type StorageBreakdown,
} from './store'
import { resetOfflinePmtilesCache } from './protocol'

export function StoragePanel({
  pending,
  outletsCount,
  revision,
  onChanged,
}: {
  pending: number
  outletsCount: number
  revision: number
  onChanged: () => void
}) {
  const [info, setInfo] = useState<StorageBreakdown | null>(null)
  const [busy, setBusy] = useState(false)

  async function refresh() {
    setInfo(await getStorageBreakdown())
  }

  useEffect(() => {
    void refresh()
  }, [revision])

  const mapsTotal = info ? info.mapsTilesBytes + info.graphsBytes + info.routesBytes : 0
  const usedPct = info && info.quotaBytes > 0 ? Math.min(100, (info.totalUsedBytes / info.quotaBytes) * 100) : 0

  async function removeOne(id: string, packId: string) {
    setBusy(true)
    try {
      await deleteInstalledPack(id)
      resetOfflinePmtilesCache(packId)
      await refresh()
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function clearAll() {
    if (!window.confirm('Delete all downloaded offline maps and cached routes? Unsent visits and drafts will be kept safely.')) {
      return
    }
    setBusy(true)
    try {
      await clearAllOfflineMaps()
      resetOfflinePmtilesCache()
      await refresh()
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="profile-section fields">
      <div className="sectionTitle">
        <h3><HardDrive size={17} /> Storage management</h3>
      </div>
      {!info ? (
        <small>Checking device storage…</small>
      ) : (
        <div className="box fields">
          <div>
            <strong>
              {formatMapBytes(info.totalUsedBytes)} used
              {info.quotaBytes > 0 ? ` of ${formatMapBytes(info.quotaBytes)}` : ''}
            </strong>
            <small>{info.persisted ? 'Protected from automatic cleanup' : 'Standard browser storage'}</small>
            {info.quotaBytes > 0 && (
              <div className="map-progress-track storage-bar" role="meter" aria-label="Device storage used"
                aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${usedPct}%` }} /></div>
            )}
          </div>
          <div className="storage-rows">
            <div><span>Offline map tiles</span><strong>{formatMapBytes(info.mapsTilesBytes)}</strong></div>
            <div><span>Offline road graphs</span><strong>{formatMapBytes(info.graphsBytes)}</strong></div>
            <div><span>Precomputed routes</span><strong>{formatMapBytes(info.routesBytes)}</strong></div>
            <div><span>App offline shell</span><strong>{formatMapBytes(info.cacheShellBytes)}</strong></div>
            <div>
              <span>Field data & pending visits</span>
              <strong>{outletsCount} shops · {pending} pending</strong>
            </div>
          </div>
          {info.packs.length > 0 && (
            <div className="map-catalog">
              {info.packs.map((pack) => (
                <div className="map-catalog-row" key={pack.id}>
                  <div>
                    <strong>{pack.label}</strong>
                    <small>
                      {pack.kind === 'beat' ? 'Auto-clears next day' : 'Kept until deleted'} · {formatMapBytes(pack.totalBytes)}
                    </small>
                  </div>
                  <button type="button" aria-label={'Remove '+pack.label} disabled={busy} onClick={() => void removeOne(pack.id, pack.packId)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
          {mapsTotal > 0 && (
            <button type="button" disabled={busy} onClick={() => void clearAll()}>
              <Trash2 size={15} /> Clear all offline maps & routes
            </button>
          )}
          <small>Deleting maps never removes your drafts or unsent visits.</small>
        </div>
      )}
    </section>
  )
}
