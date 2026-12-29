import { openDB } from 'idb'
import { useEffect, useRef, useState } from 'react'
import { coverDays, localDay, type Change, type Fix, type Pack, type Profile, type Reply, type Visit } from './models'

// Leave the previous demo store isolated so an old draft cannot reach this database.
const db = openDB('beatline-postgres', 1, {
  upgrade(database) {
    database.createObjectStore('local')
    database.createObjectStore('queue', { autoIncrement: true })
  },
})
type Pending = { id: string; actor: string; data: Change; issue?:string }
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
async function api<T>(path: string, payload?: unknown, cancel?:AbortSignal): Promise<T> {
  const read = payload === undefined
  const workspaceRequest = path === 'accounts' || path === 'login' || path.startsWith('field-pack')
  const timeout = AbortSignal.timeout(workspaceRequest ? 30000 : 12000)
  const signal = cancel ? AbortSignal.any([cancel,timeout]) : timeout
  const request = () => fetch('/api/' + path, {
    method: read ? 'GET' : 'POST',
    cache: 'no-store',
    signal,
    headers: { 'Content-Type': 'application/json', 'X-Beatline': '1' },
    body: read ? undefined : JSON.stringify(payload),
  })
  let response = await request()
  let result = await response.json().catch(() => null)
  if (read && [502,503,504].includes(response.status) && result?.code !== 'SETUP_REQUIRED') {
    await new Promise(resolve => setTimeout(resolve, 650))
    response = await request()
    result = await response.json().catch(() => null)
  }
  signal.throwIfAborted()
  if (response.ok && result !== null) return result as T
  const detail = result?.detail
  const message = Array.isArray(detail) ? detail[0]?.msg : typeof detail === 'string' ? detail : undefined
  const unavailable = response.ok || (!result && [401,403,404].includes(response.status))
  throw new ApiError(unavailable ? 502 : response.status, message ||
    (unavailable ? 'The field app could not reach its server. Try again or contact your administrator.'
      : 'The field server could not complete the request. Try again shortly.'))
}

export async function loginOptions() {
  const response = await api<{ accounts: Profile[] | null }>('accounts')
  return response.accounts
}

export function sendCoverRequest(payload:{id:string;day:string;outlets:string[];reason:string}) {
  return api('cover-requests', payload)
}

type VisitKey = Pick<Visit, 'code' | 'started'>

export function shareLiveCheckIn({code,started}:VisitKey, card:string, fix:Fix) {
  return api<{expires:string}>('live-check-in', {code,started,card,fix})
}

export function endLiveCheckIn({code,started}:VisitKey) {
  return api('live-check-in/end', {code,started})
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
      copy.events.unshift({ id: op.id, data, syncIssue:op.issue, result: { status: 'Saved on device' } })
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
  const conversationVersion = useRef<number | undefined>(undefined)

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
    setPending(queue.filter((op) => op.actor === snapshot.rep.code && !op.issue).length)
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
  async function sync(target?: string, checkedVersion?: number) {
    if (changingAccount.current) return
    if (syncing.current) {
      repeat.current = true
      return
    }
    syncing.current = true
    setBusy(true)
    let active: Pending | undefined
    let blocked = false
    const accepted: IDBValidKey[] = []
    try {
      const store = await db
      const keys = await store.getAllKeys('queue')
      for (const key of keys) {
        active = await store.get('queue', key)
        if (!active || active.actor !== actor.current || active.issue || (blocked && active.data.kind !== 'reply')) {
          active = undefined
          continue
        }
        try {
          await api('sync', {id:active.id, actor:active.actor, data:active.data})
        } catch (err) {
          if (active.data.kind === 'reply' && err instanceof ApiError && err.status !== 401) {
            if (err.status < 500) await store.put('queue', {...active, issue:err.message}, key)
            active = undefined
            continue
          }
          if (!(err instanceof ApiError) || err.status === 401 || err.status >= 500) throw err
          setRejected(active)
          setError(err.message)
          blocked = true
          active = undefined
          continue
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
      if (fresh.managerIssue) {
        conversationVersion.current = undefined
        const cached:Pack|undefined = await tx.objectStore('local').get('pack')
        if (cached?.rep.code === fresh.rep.code) {
          const archived = new Set([...(cached.survey_archive_keys || []),...(fresh.survey_archive_keys || [])])
          fresh.survey_archive_keys = [...archived]
          fresh.reports = fresh.reports?.filter(report=>!archived.has(report.rep+':'+report.id))
          fresh.events = fresh.events.map(entry=>archived.has(fresh.rep.code+':'+entry.id)?{...entry,survey_archived:true}:entry)
          const previous = new Map(cached.threads?.map(thread=>[thread.thread,thread]))
          for (const thread of fresh.threads || []) {
            const old = previous.get(thread.thread)
            if (!old || old.revision <= thread.revision) previous.set(thread.thread,thread)
          }
          // Cover access continues to come from the server, including when the office is unavailable.
          fresh.threads = [...previous.values()].filter(thread=>!['Cover','Cover request'].includes(thread.category))
            .concat((fresh.threads || []).filter(thread=>['Cover','Cover request'].includes(thread.category)))
        }
      }
      await tx.objectStore('local').put(fresh, 'pack')
      for (const key of accepted) await tx.objectStore('queue').delete(key)
      await tx.done
      if (!fresh.managerIssue && checkedVersion !== undefined) conversationVersion.current = checkedVersion
      setLogin(false)
      setOnline(true)
      setSessionExpired(false)
      if (!blocked) {
        setRejected(undefined)
        setError('')
      }
      await display()
      return !blocked
    } catch (err) {
      if (actor.current) await display()
      if (err instanceof ApiError && err.status === 401) setLogin(true)
      else if (err instanceof ApiError && err.status < 500) {
        setOnline(true)
        setRejected(active)
        setError(err.message)
      } else {
        const offlineError = !navigator.onLine || err instanceof TypeError
        const timedOut = err instanceof DOMException && err.name === 'TimeoutError'
        if (offlineError) setOnline(false)
        setError(
          offlineError
            ? 'Offline · Changes stay on this device until sync.'
            : timedOut ? 'Sync is taking longer than expected. Changes stay on this device. Try syncing again.' : String(err),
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
    let checking = false
    const chatTimer = setInterval(async () => {
      const account = actor.current
      if (!account || !navigator.onLine || document.hidden || checking || syncing.current || changingAccount.current) return
      checking = true
      try {
        const {version} = await api<{version:number}>('conversation-version')
        if (alive.current && actor.current === account && version !== conversationVersion.current) {
          await sync(undefined, version)
        }
      } catch { /* The next check or regular field sync retries. */ }
      finally { checking = false }
    }, 4000)
    return () => {
      alive.current = false
      clearInterval(timer)
      clearInterval(chatTimer)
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
    if (data.kind === 'reply') {
      const queued:Pending[] = await tx.objectStore('queue').getAll()
      if (queued.some(op=>op.actor===actor.current && op.data.kind==='reply' && op.data.thread===data.thread)) {
        throw Error('A response is already saved for this conversation.')
      }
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
      conversationVersion.current = undefined
      week.current = ''
      setPack(undefined)
      setLogin(false)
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
  async function restoreReply(thread:string, recover=false):Promise<Reply|string|undefined> {
    const storage=await db
    const tx = storage.transaction(['local','queue'],'readwrite',{durability:'strict'})
    const key = 'reply:'+actor.current+':'+thread
    let cursor = recover ? await tx.objectStore('queue').openCursor() : null
    while (cursor) {
      const op:Pending = cursor.value
      if (op.actor === actor.current && op.data.kind === 'reply' && op.data.thread === thread && op.issue) {
        await tx.objectStore('local').put(op.data,key)
        await cursor.delete()
        await tx.done
        await display()
        return op.data
      }
      cursor = await cursor.continue()
    }
    const saved = await tx.objectStore('local').get(key)
    await tx.done
    return saved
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
    restoreReply,
    sync,
    submit,
    saveDraft,
    authenticate,
    logout,
  }
}
export type Field = ReturnType<typeof useField>
