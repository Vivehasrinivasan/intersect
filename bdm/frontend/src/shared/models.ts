export interface Profile {
  code: string
  name: string
  territory: string
}
export interface Shop {
  code: string
  name: string
  owner: string
  territory?: string
  cover?: boolean
  cover_day?: string
  cover_days?: string[]
  primary_name?: string
  phone: string
  type: string
  status: string
  pin: [number, number] | null
  nearby: boolean
  shared: boolean
  eligible: boolean
  history: { day: string; time: string; purpose: string; note: string }[]
  billing: Record<string, { value: number; units: number }>
  period: string
  score: number
  gap: number
  reason: string
  age: number | null
  recovery: boolean
  current: number
  current_rank: number
  gap_rank: number
}
export interface Fix {
  lat: number
  lng: number
  accuracy: number
  captured: string
}
export interface Visit {
  kind: 'visit'
  code: string
  started: string
  finished: string
  outcome: string
  fix: Fix | null
  card: string
  exception: string
  review: string
  review_previous?: string | null
  review_current?: string | null
  blocker: string
  questions?: SurveyAnswer[]
  action: string
  assignee: string
  due: string | null
  payment: string
  amount: number
  reference: string
  order: string
  quantity: number
  no_order: string
  recap: string
}
export interface Shift {
  start: string
  end: string
  breakMinutes: number
  origin: string
  destination: string
}
export interface Beat {
  shifts: Record<string, Shift>
  kind: 'beat'
  week: string
  revision: number
  days: Record<string, string[]>
  reason: string
  appointments: Record<string, string>
}
export interface Resolution {
  kind: 'resolve'
  visit: string
  note: string
}
export interface Thread {
  thread: string
  rep: string
  owner: string
  code: string
  visit: string
  category: string
  revision: number
  due: string
  opened?: string
  state: string
  decision: string
  action_for?: 'BDM' | 'Manager' | null
  confirmation_for?: 'BDM' | 'Manager'
  request?: string | null
  correction_kind?: Correction['kind'] | null
  edit_requested?: boolean
  archived?: boolean
  outlet_name?: string
  outlet_territory?: string
  rep_name?: string
  rep_territory?: string
  owner_name?: string
  owner_territory?: string
  completed_by?: string
  messages: {actor: string; actor_name?: string; change: string; note: string; at: string; correction?: Correction['kind']}[]
}
export type Correction =
  | { kind:'report'; review:string; blocker:string; review_previous:string|null; review_current:string|null; questions:SurveyAnswer[] }
  | { kind:'order'; order:string; quantity:number }
  | { kind:'collection'; amount:number; reference:string }
export type Reply = { kind: 'reply'; thread: string; revision: number; change: string; note: string; correction?:Correction }
export type SurveyAnswer = { question: string; answer: string }
export type VisitNote = { kind: 'visit_note'; visit: string; review: string; blocker: string; questions: SurveyAnswer[] }
export type Change = Beat | Visit | Resolution | Reply | VisitNote
export type CoverOutlet = {code:string; name:string; territory:string; type:string; contact:string;
  assigned:Profile|null; completed:Profile|null; removed:boolean}
export type CoverRequest = {id:string; day:string; reason:string; created:string;
  state:'Pending'|'Approved'|'Declined'|'Cancelled'; revision:number; note:string; shops:CoverOutlet[];legacy_visit:string}
export const coverDays = (s:Shop) => s.cover_days ?? (s.cover_day ? [s.cover_day] : [])
export interface Entry {
  id: string
  data: Change
  received?: string
  syncIssue?: string
  report_amended_at?: string
  survey_archived?: boolean
  result: { status: string; proximity?: string; card?: string; cover?: boolean; cover_request?: string; cancelled?: boolean; cancel_reason?: string }
}
export type VisitEntry = Entry & { data: Visit }
export interface Pack {
  reports?: OutletReportEntry[]
  survey_archive_keys?: string[]
  beat_history?: {revision:number; at:string; reason:string; before:Record<string,string[]>|null; days:Record<string,string[]>}[]
  threads?: Thread[]
  cover_requests?: CoverRequest[]
  managerIssue?: boolean
  shifts: Beat['shifts']
  rep: Profile
  shops: Shop[]
  today: string
  week: string
  days: Beat['days']
  appointments: Beat['appointments']
  revision: number
  capacity: number
  events: Entry[]
  synced: string
}
export type OutletReportEntry = {id:string; rep:string; visitor:string; territory:string; status:string; cover:boolean;
  data:Omit<Visit,'fix'|'card'>}

export const localDay = (iso: string) =>
  new Date(new Date(iso).getTime() + 19800000).toISOString().slice(0, 10)
export const shift = (day: string, offset: number) =>
  new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10)
export const displayDate = (
  day: string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' },
) => new Date(day).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...options })
export const money = (n: number) => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(n))
export const periodName = (p: string) => displayDate(p + '-01', { month: 'short' })
export function comparison(shop: Shop) {
  const prev = shift(shop.period + '-01', -1).slice(0, 7)
  const current = shop.billing[shop.period]
  const prior = shop.billing[prev]
  return { prev, prior, current, delta: current && prior ? current.units - prior.units : null }
}
export const directions = (s: Shop) =>
  'https://www.google.com/maps/dir/?api=1&destination=' + s.pin?.join(',')
export function visits(pack: Pack) {
  const notes = new Map<string, {data:VisitNote; received?:string}>()
  for (const entry of pack.events) {
    if (entry.data.kind === 'visit_note' && !notes.has(entry.data.visit)) notes.set(entry.data.visit, {data:entry.data, received:entry.received})
  }
  return pack.events.filter((e): e is VisitEntry => e.data.kind === 'visit').map(entry => {
    const note = notes.get(entry.id)
    if (!note || (note.received && entry.report_amended_at && note.received < entry.report_amended_at)) return entry
    return {...entry, data: {...entry.data, review: note.data.review, blocker: note.data.blocker, questions: note.data.questions}}
  })
}
export function tasks(pack: Pack) {
  const resolved = new Set(
    pack.events.flatMap((e) => (e.data.kind === 'resolve' ? [e.data.visit] : [])),
  )
  return visits(pack)
    .filter((e) => e.data.action && e.data.assignee === 'BDM' && !resolved.has(e.id) &&
      !e.result.cancelled && e.result.status !== 'Auto-cancelled' &&
      !pack.threads?.some(t => t.category === 'Promise' && t.visit === e.id))
    .sort((a, b) => (a.data.due || '').localeCompare(b.data.due || ''))
}
