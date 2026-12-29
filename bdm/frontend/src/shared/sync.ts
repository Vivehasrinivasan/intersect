import { openDB } from 'idb'
import { useEffect, useRef, useState } from 'react'
import type { Change, Pack, Profile, Visit } from './models'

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
async function api<T>(path: string, payload?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: payload ? 'POST' : 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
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

function preview(pack: Pack, queue: Pending[]) {
  const copy = { ...pack, events: [...pack.events] }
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
  const syncing = useRef(false)
  const week = useRef('')
  const actor = useRef('')
  const alive = useRef(true)
  const repeat = useRef(false)
  const changingAccount = useRef(false)

  async function display() {
    const store = await db
    const snapshot: Pack | undefined = await store.get('local', 'pack')
    if (!snapshot) return
    actor.current = snapshot.rep.code
    const tx = store.transaction('local', 'readwrite')
    const legacy = await tx.store.get('draft')
    const draftKey = 'draft:' + snapshot.rep.code
    if (legacy) {
      await tx.store.put(legacy, draftKey)
      await tx.store.delete('draft')
    }
    setDraft(await tx.store.get(draftKey))
    await tx.done
    const queue: Pending[] = await store.getAll('queue')
    setPending(queue.filter((op) => op.actor === snapshot.rep.code).length)
    if (Date.now() - Date.parse(snapshot.synced) > 43200000) {
      setLogin(true)
      return
    }
    setPack(preview(snapshot, queue))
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
      const tx = store.transaction(['local', 'queue'], 'readwrite')
      await tx.objectStore('local').put(fresh, 'pack')
      for (const key of accepted) await tx.objectStore('queue').delete(key)
      await tx.done
      setLogin(false)
      if (!active) {
        setRejected(undefined)
        setError('')
      }
      await display()
    } catch (err) {
      if (actor.current) await display()
      if (err instanceof ApiError && err.status === 401) setLogin(true)
      else if (err instanceof ApiError && err.status < 500) {
        setRejected(active)
        setError(err.message)
      } else
        setError(
          err instanceof TypeError || (err instanceof DOMException && err.name === 'TimeoutError')
            ? 'Offline · Changes stay on this device until sync.'
            : String(err),
        )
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
      if (alive.current && !document.hidden) void sync()
    }
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    const timer = setInterval(refresh, 30000)
    return () => {
      alive.current = false
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  async function saveDraft(next?: Visit) {
    setDraft(next)
    try {
      const storage = await db
      const key = 'draft:' + actor.current
      if (next) await storage.put('local', next, key)
      else await storage.delete('local', key)
    } catch {
      setError('Device storage failed. Keep this page open.')
    }
  }
  async function submit(data: Change) {
    const storage = await db
    const tx = storage.transaction(['local', 'queue'], 'readwrite')
    await tx.objectStore('queue').add({ id: crypto.randomUUID(), actor: actor.current, data })
    if (data.kind === 'visit') await tx.objectStore('local').delete('draft:' + actor.current)
    if (data.kind === 'reply') await tx.objectStore('local').delete('reply:' + actor.current + ':' + data.thread)
    await tx.done
    await display()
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
    loginRequired,
    rejected,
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
