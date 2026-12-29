import { openDB } from 'idb'
import { useEffect, useRef, useState } from 'react'
import { coverDays, localDay, type Change, type Pack, type Profile, type Visit } from './models'

// Leave the previous demo store isolated so an old draft cannot reach this database.
const db = openDB('beatline-postgres', 1, {
  upgrade(database) {
    database.createObjectStore('local')
    database.createObjectStore('queue', { autoIncrement: true })
  },
})
type Pending = { id: string; actor: string; data: Change }
class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
async function api<T>(path: string, payload?: unknown, cancel?:AbortSignal): Promise<T> {
  const timeout=AbortSignal.timeout(12000)
  const response = await fetch('/api/' + path, {
    method: payload ? 'POST' : 'GET',
    cache: 'no-store',
    signal: cancel?AbortSignal.any([cancel,timeout]):timeout,
    headers: { 'Content-Type': 'application/json', 'X-Beatline': '1' },
    body: payload ? JSON.stringify(payload) : undefined,
  })
  if (!response.ok) {
    const { detail } = await response.json().catch(() => ({}))
    throw new ApiError(
      response.status,
      Array.isArray(detail) ? detail[0].msg : detail || 'Server unavailable',
    )
  }
  return response.json()
}

export async function loginOptions() {
  const response = await api<{ accounts: Profile[] | null }>('accounts')
  return response.accounts
}

export function sendCoverRequest(payload:{id:string;day:string;outlets:string[];reason:string}) {
  return api('cover-requests', payload)
}

export async function shareCoverLocation(actor:string, cancel:AbortSignal) {
  if (!navigator.geolocation) throw Error('Location is unavailable on this browser.')
  const position = await new Promise<GeolocationPosition>((resolve,reject)=>{
    navigator.geolocation.getCurrentPosition(resolve,err=>reject(Error(err.code===1
      ?'Location was not shared. Your data is already synced.'
      :'Could not read a location. Your data is already synced.')),
    {enableHighAccuracy:false, timeout:8000, maximumAge:0})
  })
  cancel.throwIfAborted()
  await api('cover-location',{actor,lat:position.coords.latitude,lng:position.coords.longitude,
    accuracy:position.coords.accuracy,captured:new Date(position.timestamp).toISOString()},cancel)
}

function preview(pack: Pack, queue: Pending[]) {
  const today = localDay(new Date().toISOString())
  const copy = { ...pack, today, events: [...pack.events] }
  for (const op of queue) {
    if (op.actor !== pack.rep.code) continue
    const data = op.data
    if (data.kind === 'beat') {
      if (data.week === pack.week) {
        copy.days = data.days
        copy.appointments = data.appointments
        copy.shifts = data.shifts
        copy.revision = data.revision + 1
      }
    } else if (!copy.events.some((e) => e.id === op.id)) {
      copy.events.unshift({ id: op.id, data, result: { status: 'Saved on device' } })
    }
  }
  return copy
}
export function useField() {
  const [pack, setPack] = useState<Pack>()
  const [draft, setDraft] = useState<Visit>()
  const [pending, setPending] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loginRequired, setLogin] = useState(false)
  const [rejected, setRejected] = useState<Pending>()
  const [online, setOnline] = useState(() => navigator.onLine)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null)
  const [deviceSaved, setDeviceSaved] = useState(true)
  const [draftSaveFailed, setDraftSaveFailed] = useState(false)
  const draftWrite = useRef(0)
  const syncing = useRef(false)
  const week = useRef('')
  const actor = useRef('')
  const alive = useRef(true)
  const repeat = useRef(false)
  const changingAccount = useRef(false)

  async function refreshStorage() {
    if (!navigator.storage?.estimate) return
    try {
      const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([
        navigator.storage.estimate(),
        navigator.storage.persisted?.() ?? Promise.resolve(false),
      ])
      if (alive.current) setStorageInfo({ usage, quota, persisted })
    } catch { /* Non-fatal diagnostic info. */ }
  }
  async function display() {
    const store = await db
    const version = draftWrite.current
    const tx = store.transaction(['local','queue'], 'readwrite', {durability:'strict'})
    const local = tx.objectStore('local')
    const snapshot: Pack | undefined = await local.get('pack')
    if (!snapshot) return
    actor.current = snapshot.rep.code
    const legacy = await local.get('draft')
    const draftKey = 'draft:' + snapshot.rep.code
    if (legacy && !(await local.get(draftKey))) {
      await local.put(legacy, draftKey)
      await local.delete('draft')
    }
    const savedDraft = await local.get(draftKey)
    const today = localDay(new Date().toISOString())
    const validShops = snapshot.shops.filter(s => !s.cover || coverDays(s).some(day=>day>=today))
    if(validShops.length !== snapshot.shops.length) {
      const visible = new Set(validShops.map(shop=>shop.code))
      snapshot.shops = validShops
      snapshot.reports = snapshot.reports?.filter(report=>visible.has(report.data.code))
      await local.put(snapshot,'pack')
    }
    const queue: Pending[] = await tx.objectStore('queue').getAll()
    await tx.done
    if (version === draftWrite.current) setDraft(savedDraft)
    if (!week.current) week.current = snapshot.week
    setPending(queue.filter((op) => op.actor === snapshot.rep.code).length)
    const expired = Date.now() - Date.parse(snapshot.synced) > 43200000
    setSessionExpired(expired)
    if (expired && navigator.onLine) {
      setLogin(true)
      return
    }
    setPack(preview(snapshot, queue))
    void navigator.storage?.persist?.().catch(() => false)
    void refreshStorage()
  }
  async function sync(target?: string) {
    if (changingAccount.current) return
    if (syncing.current) {
      repeat.current = true
      return
    }
    syncing.current = true
    setBusy(true)
    let active: Pending | undefined
    const accepted: IDBValidKey[] = []
    try {
      const store = await db
      const keys = await store.getAllKeys('queue')
      for (const key of keys) {
        active = await store.get('queue', key)
        if (!active || active.actor !== actor.current) {
          active = undefined
          continue
        }
        try {
          await api('sync', active)
        } catch (err) {
          if (!(err instanceof ApiError) || err.status === 401 || err.status >= 500) throw err
          setRejected(active)
          setError(err.message)
          break
        }
        accepted.push(key)
        active = undefined
      }
      const requested = target ?? week.current
      const fresh = await api<Pack>('field-pack' + (requested ? '?week=' + requested : ''))
      if (actor.current && actor.current !== fresh.rep.code) {
        setLogin(true)
        throw new Error('Sign in with the original account to recover this workspace.')
      }
      week.current = fresh.week
      const tx = store.transaction(['local', 'queue'], 'readwrite', {durability:'strict'})
      await tx.objectStore('local').put(fresh, 'pack')
      for (const key of accepted) await tx.objectStore('queue').delete(key)
      await tx.done
      setLogin(false)
      setOnline(true)
      setSessionExpired(false)
      if (!active) {
        setRejected(undefined)
        setError('')
      }
      await display()
      return !active
    } catch (err) {
      if (actor.current) await display()
      if (err instanceof ApiError && err.status === 401) setLogin(true)
      else if (err instanceof ApiError && err.status < 500) {
        setOnline(true)
        setRejected(active)
        setError(err.message)
      } else {
        const offlineError = err instanceof TypeError || (err instanceof DOMException && err.name === 'TimeoutError')
        if (offlineError) setOnline(false)
        setError(
          offlineError
            ? 'Offline · Changes stay on this device until sync.'
            : String(err),
        )
      }
    } finally {
      syncing.current = false
      setBusy(false)
      if (repeat.current) {
        repeat.current = false
        void sync()
      }
    }
  }
  useEffect(() => {
    alive.current = true
    display()
      .then(() => sync())
      .catch((e) => setError(String(e)))
    const refresh = () => {
      setOnline(navigator.onLine)
      if (alive.current && !document.hidden) void sync()
    }
    const handleOffline = () => {
      setOnline(false)
      setError('Offline · Changes stay on this device until sync.')
    }
    window.addEventListener('online', refresh)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, 30000)
    return () => {
      alive.current = false
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  useEffect(() => {
    if (!draft || deviceSaved) return
    const waitForSave = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', waitForSave)
    return () => window.removeEventListener('beforeunload', waitForSave)
  }, [draft, deviceSaved])

  async function saveDraft(next?: Visit) {
    const version = ++draftWrite.current
    const key = 'draft:' + actor.current
    setDraft(next)
    setDeviceSaved(false)
    setDraftSaveFailed(false)
    try {
      const storage = await db
      const tx = storage.transaction('local','readwrite',{durability:'strict'})
      if (next) await tx.store.put(next, key)
      else await tx.store.delete(key)
      await tx.done
      if (draftWrite.current === version) setDeviceSaved(true)
    } catch {
      if (draftWrite.current === version) setDraftSaveFailed(true)
      setError('Device storage failed. Keep this page open.')
    }
  }
  async function submit(data: Change) {
    const storage = await db
    const tx = storage.transaction(['local', 'queue'], 'readwrite', {durability:'strict'})
    const draftKey = 'draft:' + actor.current
    if (data.kind === 'visit') {
      const saved = await tx.objectStore('local').get(draftKey)
      if (saved?.started !== data.started || saved?.code !== data.code) {
        throw Error('This draft was changed or already submitted in another tab.')
      }
      await tx.objectStore('local').delete(draftKey)
    }
    await tx.objectStore('queue').add({ id: crypto.randomUUID(), actor: actor.current, data })
    if (data.kind === 'reply') await tx.objectStore('local').delete('reply:' + actor.current + ':' + data.thread)
    await tx.done
    if (data.kind === 'visit') setDraft(undefined)
    await display().catch(() => setError('Saved on device. Refresh to see the local receipt.'))
    void sync()
  }
  async function recover() {
    const storage = await db
    const tx = storage.transaction(['local', 'queue'], 'readwrite')
    let cursor = await tx.objectStore('queue').openCursor()
    while (cursor && cursor.value.id !== rejected?.id) cursor = await cursor.continue()
    if (!cursor || cursor.value.actor !== actor.current) return
    const op: Pending = cursor.value
    if (op.data.kind === 'visit') {
      if (draft) throw Error('Finish the current draft first.')
      await tx.objectStore('local').put(op.data, 'draft:' + actor.current)
    }
    if (op.data.kind === 'reply') {
      await tx.objectStore('local').put(op.data.note, 'reply:' + actor.current + ':' + op.data.thread)
    }
    await cursor.delete()
    await tx.done
    await display()
    setRejected(undefined)
    await sync()
  }
  async function authenticate(code: string, password: string) {
    if (syncing.current || changingAccount.current) throw Error('Sync is finishing. Try again in a moment.')
    changingAccount.current = true
    try {
      const session = await api<{ code: string }>('login', { code, password })
      void navigator.storage?.persist?.().catch(() => false)
      await (await db).delete('local', 'pack')
      actor.current = session.code
      week.current = ''
      setPack(undefined)
      setRejected(undefined)
    } finally {
      changingAccount.current = false
    }
    await sync('')
  }
  async function logout() {
    if (syncing.current || changingAccount.current) throw Error('Sync is finishing. Try again in a moment.')
    changingAccount.current = true
    try {
      await api('logout', {})
      await (await db).delete('local', 'pack')
      location.replace('/')
    } catch (err) {
      changingAccount.current = false
      throw err
    }
  }
  async function recoverNote(thread:string) {
    const storage=await db
    return storage.get('local','reply:'+actor.current+':'+thread)
  }
  return {
    pack,
    draft,
    pending,
    busy,
    error,
    online,
    sessionExpired,
    storageInfo,
    loginRequired,
    rejected,
    deviceSaved,
    draftSaveFailed,
    refreshStorage,
    recover,
    recoverNote,
    sync,
    submit,
    saveDraft,
    authenticate,
    logout,
  }
}
export type Field = ReturnType<typeof useField>
