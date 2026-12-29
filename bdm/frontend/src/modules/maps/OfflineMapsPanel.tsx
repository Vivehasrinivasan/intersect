import { useEffect, useRef, useState } from 'react'
import { Download, Map as MapIcon, RefreshCw, Trash2, X } from 'lucide-react'
import {
  deleteInstalledPack,
  fetchCatalog,
  formatMapBytes,
  installBeatMapPack,
  installTerritoryPack,
  listInstalledPacks,
  type CatalogPack,
  type InstalledPack,
} from './store'
import { resetOfflinePmtilesCache } from './protocol'

export function OfflineMapsPanel({
  today,
  online,
  beatStopCodes,
  territory,
  onChanged,
  openMap,
}: {
  today: string
  online: boolean
  beatStopCodes: string[]
  territory: string
  onChanged: () => void
  openMap: () => void
}) {
  const [installed, setInstalled] = useState<InstalledPack[]>([])
  const [catalog, setCatalog] = useState<CatalogPack[]>([])
  const [currentPackId, setCurrentPackId] = useState('')
  const [busyId, setBusyId] = useState('')
  const [progress, setProgress] = useState<{ pct: number; label: string } | null>(null)
  const [error, setError] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  async function refresh() {
    const packs = await listInstalledPacks()
    setInstalled(packs)
    if (online) {
      try {
        const cat = await fetchCatalog()
        setCatalog(cat.packs)
        setCurrentPackId(cat.currentPackId)
      } catch { /* Offline or unreachable */ }
    }
  }

  useEffect(() => {
    void refresh()
    return () => abortRef.current?.abort()
  }, [online, today])

  const todayPack = installed.find((p) => p.kind === 'beat' && p.day === today)
  const installedIds = new Set(installed.map((p) => p.packId))
  const hasNewStops = Boolean(
    todayPack && beatStopCodes.some((code) => !todayPack.stopCodes.includes(code)),
  )

  async function downloadBeat() {
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setBusyId('beat')
    setError('')
    setProgress({ pct: 5, label: "Preparing today's beat…" })
    try {
      await installBeatMapPack(today, (pct, label) => setProgress({ pct, label }), ctrl.signal)
      resetOfflinePmtilesCache()
      await refresh()
      onChanged()
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : 'Download failed.')
    } finally {
      setBusyId('')
      setProgress(null)
      abortRef.current = null
    }
  }

  async function downloadTerritory(item: CatalogPack) {
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setBusyId(item.id)
    setError('')
    setProgress({ pct: 5, label: `Preparing ${item.territory}…` })
    try {
      await installTerritoryPack(item, (pct, label) => setProgress({ pct, label }), ctrl.signal)
      resetOfflinePmtilesCache(item.id)
      await refresh()
      onChanged()
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : 'Download failed.')
    } finally {
      setBusyId('')
      setProgress(null)
      abortRef.current = null
    }
  }

  async function removePack(id: string, packId: string) {
    setError('')
    await deleteInstalledPack(id)
    resetOfflinePmtilesCache(packId)
    await refresh()
    onChanged()
  }

  return (
    <section className="profile-section fields">
      <div className="sectionTitle">
        <h3><MapIcon size={17} /> Offline maps</h3>
      </div>

      <div className="box fields">
        <div className="map-pack-head">
          <div>
            <strong>Today's beat · {territory}</strong>
            <small>
              {todayPack
                ? `Saved · ${formatMapBytes(todayPack.totalBytes)} · ${todayPack.stopCodes.length} pinned stops${todayPack.hasRoutes ? ' · Routes ready' : ''}`
                : `${beatStopCodes.length} pinned stops · Optional download, auto-clears after today`}
            </small>
          </div>
          {todayPack && <span className={'badge ' + (hasNewStops ? 'amber' : 'green')}>{hasNewStops ? 'New stop' : 'Ready'}</span>}
        </div>
        <div className="split">
          <button
            type="button"
            className={todayPack && !hasNewStops ? undefined : 'primary'}
            disabled={!online || Boolean(busyId)}
            onClick={() => void downloadBeat()}
          >
            {busyId === 'beat' ? <RefreshCw /> : <Download />}
            {busyId === 'beat' ? 'Downloading…' : todayPack ? (hasNewStops ? 'Update map' : 'Refresh map') : 'Download'}
          </button>
          <button type="button" onClick={openMap}>
            <MapIcon />
            Open map
          </button>
        </div>
        {todayPack && (
          <button type="button" onClick={() => void removePack(todayPack.id, todayPack.packId)}>
            <Trash2 size={15} /> Remove today's map
          </button>
        )}
      </div>

      {progress && busyId && (
        <div className="map-progress" role="status">
          <div className="map-progress-head">
            <small>{progress.label}</small>
            <button type="button" className="icon" aria-label="Cancel download" onClick={() => abortRef.current?.abort()}>
              <X size={16} />
            </button>
          </div>
          <div className="map-progress-track"><i style={{ width: `${progress.pct}%` }} /></div>
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      {online && catalog.length > 0 && (
        <details>
          <summary>Territory map packs ({catalog.length})</summary>
          <div className="map-catalog">
            {[...catalog]
              .sort((a, b) => Number(b.id === currentPackId) - Number(a.id === currentPackId))
              .map((item) => {
                const saved = installed.find((p) => p.kind === 'territory' && p.packId === item.id)
                const available = item.hasTiles || item.hasGraph
                return (
                  <div className="map-catalog-row" key={item.id}>
                    <div>
                      <strong>{item.territory}{item.id === currentPackId ? ' · Yours' : ''}</strong>
                      <small>
                        {item.pinnedOutlets} outlets ·{' '}
                        {available ? formatMapBytes(item.totalBytes) : 'Not generated yet'}
                        {saved ? ' · Installed' : installedIds.has(item.id) ? ' · Shared with beat' : ''}
                      </small>
                    </div>
                    {saved ? (
                      <button type="button" disabled={Boolean(busyId)} onClick={() => void removePack(saved.id, item.id)}>
                        Remove map
                      </button>
                    ) : (
                      <button type="button" disabled={!available || Boolean(busyId)} onClick={() => void downloadTerritory(item)}>
                        {busyId === item.id ? '…' : 'Install'}
                      </button>
                    )}
                  </div>
                )
              })}
          </div>
        </details>
      )}
      {!online && (
        <small>Connect to the internet to install or update additional area maps.</small>
      )}
    </section>
  )
}
