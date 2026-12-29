import { Sheet } from './shared/Sheet'
import { SignIn } from './modules/auth/SignIn'
import { ShopRow } from './modules/outlets/ShopRow'
import { createRoot } from 'react-dom/client'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CloudCheck,
  CloudOff,
  Compass,
  Copy,
  Download,
  History,
  ListChecks,
  Map as MapIcon,
  MapPin,
  Navigation,
  NotebookPen,
  PhoneCall,
  Plus,
  RefreshCw,
  Route,
  Search,
  Users,
  SlidersHorizontal,
  Store,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import {
  type Pack,
  type Shop,
  coverDays,
  directions,
  displayDate,
  localDay,
  money,
  periodName,
  shift,
  tasks,
  visits,
} from './shared/models'
import { shareCoverLocation, type Field, useField } from './shared/sync'
import { Detail } from './modules/outlets/Details'
import { OutletReport } from './modules/outlets/OutletReport'
import { VisitForm, beginVisit } from './modules/visits/VisitForm'
import { SurveyPermission } from './modules/visits/SurveyPermission'
import { Planner } from './modules/planning/Planner'
import { MonthCalendar, mondayOf } from './modules/planning/MonthCalendar'
import RouteArt from './modules/planning/RouteArt'
import { ManagerInbox, active } from './modules/coordination/ManagerInbox'
import { CoverSection, useCoverUpdates, type CoverTab } from './modules/coordination/CoverSection'
import { CoverForm } from './modules/coordination/CoverForm'
import { OfflineMapsPanel } from './modules/maps/OfflineMapsPanel'
import type { LastVisitFix } from './modules/maps/OfflineMapView'
import { StoragePanel } from './modules/maps/StoragePanel'
import {
  cleanupExpiredBeatPacks,
  getInstalledPack,
  getPref,
  installBeatMapPack,
  setPref,
  type InstalledPack,
} from './modules/maps/store'

const OfflineMapView = lazy(() =>
  import('./modules/maps/OfflineMapView').then((m) => ({ default: m.OfflineMapView })),
)

const tabs = [
  ['My beat', Route],
  ['Outlets', Store],
  ['Activity', History],
  ['Temporary cover', Users],
] as const
type Panel = 'profile' | 'details' | 'report' | 'visit' | 'edit' | 'sync' | 'task' | 'activity' | 'cover' | 'nav-offline' | null
function App() {
  const field = useField()
  if (field.loginRequired) return <SignIn field={field} />
  if (!field.pack)
    return (
      <div className="signin fields card">
        <div className="brand">
          <img src="/mark.svg" alt="" />
          Intersect
        </div>
        <h2>{field.error || 'Getting your beat ready…'}</h2>
        {field.error && <button onClick={() => field.sync()}>Retry</button>}
      </div>
    )
  return <Workspace key={field.pack.rep.code} field={field} pack={field.pack} />
}
function Workspace({ field: f, pack: p }: { field: Field; pack: Pack }) {
  const [tab, setTab] = useState(0)
  const [date, setDate] = useState(p.today)
  const [panel, setPanel] = useState<Panel>(null)
  const [reportFromVisit,setReportFromVisit]=useState(false)
  const [code, setCode] = useState('')
  const [eventId, setEvent] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [visitFilter, setVisitFilter] = useState('all')
  const [outletGroup,setOutletGroup]=useState('regular')
  const [activityView, setActivityView] = useState<'followups' | 'visits'>('followups')
  const [historyQuery,setHistoryQuery]=useState('')
  const [historyLimit,setHistoryLimit]=useState(30)
  const [conversation,setConversation]=useState('')
  function openConversation(key:string){
    setPanel(null)
    setActivityView('followups')
    setTab(2)
    setConversation(key)
  }
  const [coverView,setCoverView]=useState<CoverTab>('requests')
  const [offerLocation,setOfferLocation]=useState(false)
  const [sharing,setSharing]=useState(false)
  const [locationStatus,setLocationStatus]=useState('')
  const locationShare=useRef<AbortController|null>(null)
  const [notice, setNotice] = useState('')
  const lastManagerUpdate = useRef<string | undefined>(undefined)
  const [formError, setFormError] = useState('')
  const [mapRevision, setMapRevision] = useState(0)
  const [todayMapPack, setTodayMapPack] = useState<InstalledPack | null>(null)
  const [dismissedBeatDay, setDismissedBeatDay] = useState('')
  const [dismissedStopSig, setDismissedStopSig] = useState('')
  const [beatMapBusy, setBeatMapBusy] = useState(false)
  const [mapViewShop, setMapViewShop] = useState<Shop | null>(null)
  const [offlineNavShop, setOfflineNavShop] = useState<Shop | null>(null)
  const shops = new Map(p.shops.map((s) => [s.code, s]))
  const cover = useCoverUpdates(p)
  const outletName = (id:string) => shops.get(id)?.name || p.threads?.find(t=>t.code===id&&t.outlet_name)?.outlet_name || 'Outlet name unavailable'
  const day = p.days[date] ? date : p.days[p.today] ? p.today : p.week
  const today = day === p.today
  const records = visits(p)
  const actions = tasks(p)
  const managerInbox = p.threads?.some(t=>!['Cover','Cover request'].includes(t.category))
  const activeThreads = (p.threads || []).filter(t=>active(t,p.rep.code))
  const followCount = actions.length + activeThreads.length
  const beatFollowUps = [
    ...activeThreads.map(thread=>({key:thread.thread,code:thread.code,due:thread.due,
      note:thread.messages.at(-1)?.note||thread.category,open:()=>openConversation(thread.thread)})),
    ...actions.map(entry=>({key:entry.id,code:entry.data.code,due:entry.data.due,
      note:entry.data.action,open:()=>{setEvent(entry.id);setPanel('task')}})),
  ].sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'))
  const matchingHistory = activityView==='visits' ? records.filter(entry=>[
    outletName(entry.data.code),localDay(entry.data.started),displayDate(entry.data.started),entry.data.outcome,entry.result.status,
  ].some(value=>value.toLowerCase().includes(historyQuery.trim().toLowerCase()))) : []
  const activityRows = activityView==='visits' ? matchingHistory.slice(0,historyLimit) : actions
  useEffect(()=>{
    if(p.managerIssue)return
    const latest = (p.threads || []).flatMap(thread=>
      ['Cover','Cover request'].includes(thread.category)?[]:thread.messages
        .filter(message=>message.actor==='Manager'&&!['Acknowledge','Start'].includes(message.change)))
      .reduce((at,message)=>message.at>at?message.at:at,'')
    const previous = lastManagerUpdate.current
    if(previous!==undefined&&latest>previous)setNotice('New manager update in Activity')
    lastManagerUpdate.current = latest
  },[p.threads,p.managerIssue])
  const delegated = new Set(p.threads?.filter(t=>t.category==='Cover'&&t.due.slice(0,7)===day.slice(0,7)&&t.owner===p.rep.code&&
    t.state!=='Cancelled').map(t=>t.code))
  const assigned = p.days[day].filter(c=>!delegated.has(c)).map((c) => shops.get(c)!).filter(Boolean)
  const planned = [...assigned, ...p.shops.filter(s=>s.cover&&coverDays(s).includes(day))]
  const finished = (s: Shop) =>
    records.find(
      (e) =>
        e.data.code === s.code &&
        localDay(e.data.started) === day &&
        !e.result.cancelled &&
        e.result.status !== 'Auto-cancelled' &&
        !['Call', 'Cover request'].includes(e.data.outcome),
    )
  const remaining = planned.filter((s) => !finished(s))
  const next = remaining[0]
  const lastVisitFix: LastVisitFix | null = (() => {
    const withFix = records
      .filter((e) => e.data.fix && Number.isFinite(e.data.fix.lat) && Number.isFinite(e.data.fix.lng))
      .sort((a, b) => Date.parse(b.data.fix!.captured || b.data.finished) - Date.parse(a.data.fix!.captured || a.data.finished))
    const chosen = withFix.find((e) => localDay(e.data.started) === p.today) || withFix[0]
    if (!chosen?.data.fix) return null
    return {
      lat: chosen.data.fix.lat,
      lng: chosen.data.fix.lng,
      accuracy: chosen.data.fix.accuracy,
      captured: chosen.data.fix.captured || chosen.data.finished,
      label: outletName(chosen.data.code),
    }
  })()
  const count = planned.filter((s) => {
    const e = finished(s)
    return e && e.data.outcome !== 'Skipped'
  }).length
  const draft = f.draft
  const archivedDraft: Shop | undefined = draft?.code === code && panel === 'visit' ? {
    code, name: outletName(code), owner:'', phone:'', type:'', status:'', pin:null, nearby:false, shared:false,
    eligible:false, history:[], billing:{}, period:localDay(draft.started).slice(0,7),
    score:0, gap:0, reason:'Outlet access ended', age:null, recovery:false, current:0,
    current_rank:0, gap_rank:0, cover:true,
  } : undefined
  const current = shops.get(code) || archivedDraft
  const entry = records.find((e) => e.id === eventId)
  const reps = p.rep
  const focus = p.shops
    .filter((s) => s.recovery && s.eligible && !planned.includes(s) && !finished(s))
    .slice(0, 3)
  const doneToday = records.filter((e) => localDay(e.data.started) === day)
  const visited = new Set(records.filter(e=> {
    const date = localDay(e.data.started)
    return date >= p.week && date <= shift(p.week,6) &&
      !e.result.cancelled &&
      e.result.status !== 'Auto-cancelled' &&
      !['Call','Skipped','Cover request'].includes(e.data.outcome)
  }).map(e=>e.data.code))
  const filtered = p.shops.filter(
    (s) =>
      !!s.cover === (outletGroup==='temporary') &&
      (!filter || s.reason === filter) &&
      (visitFilter === 'all' || visited.has(s.code) === (visitFilter === 'visited')) &&
      [s.name, s.territory, s.owner, s.type].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const errors = f.error || formError
  const syncLabel = !f.online
    ? (f.pending > 0 ? `Offline · ${f.pending}` : 'Offline')
    : errors
      ? (f.pending > 0 ? `Retry · ${f.pending}` : 'Sync issue')
      : f.pending > 0
        ? `${f.pending} pending`
        : 'Synced'
  const formatBytes = (bytes: number) =>
    bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
  function close() {
    locationShare.current?.abort()
    setOfferLocation(false)
    setLocationStatus('')
    setPanel(null)
    setFormError('')
  }
  function go(n: number) {
    setTab(n)
    setFilter('')
    setQuery('')
    window.scrollTo(0, 0)
  }
  function open(s: Shop) {
    setCode(s.code)
    setPanel('details')
  }
  function schedule(shop?: Shop) {
    setCode(shop?.code || '')
    setPanel('edit')
  }
  function start(s: Shop, call = false) {
    if (s.cover && !coverDays(s).includes(p.today) && f.draft?.code !== s.code) {
      setNotice('You can log this visit on its cover date.')
      return
    }
    if (!s.cover && p.threads?.some(t=>t.category==='Cover'&&t.code===s.code&&t.due===p.today&&t.owner===p.rep.code&&
      !['Cancelled','Confirmed','Resolved'].includes(t.state))&&f.draft?.code!==s.code) {
      setNotice('Another BDM is covering this outlet today.')
      return
    }
    if (f.draft && f.draft.code !== s.code) {
      setNotice('Finish the open visit first.')
      close()
      return
    }
    setCode(s.code)
    if (!f.draft) void f.saveDraft(beginVisit(s, call ? 'Call' : 'Owner'))
    setPanel('visit')
  }
  async function selectDate(iso: string) {
    if (p.days[iso]) {
      setDate(iso)
      return
    }
    if (!f.online) {
      setNotice("Connect to load that week's beat.")
      return
    }
    await f.sync(mondayOf(iso))
    setDate(iso)
  }
  const coverStopDays = new Set(
    p.shops.filter((s) => s.cover).flatMap((s) => coverDays(s)),
  )
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 4000)
      return () => clearTimeout(timer)
    }
  }, [notice])
  useEffect(() => {
    let alive = true
    async function syncMapLifecycle() {
      await cleanupExpiredBeatPacks(p.today)
      const [todayPack, dDay, dSig] = await Promise.all([
        getInstalledPack(`beat:${p.today}`),
        getPref<string>('dismissedBeatDay'),
        getPref<string>('dismissedStopSig'),
      ])
      if (!alive) return
      setTodayMapPack(todayPack || null)
      setDismissedBeatDay(dDay || '')
      setDismissedStopSig(dSig || '')
    }
    void syncMapLifecycle()
    return () => { alive = false }
  }, [p.today, mapRevision])

  const todayPinnedCodes = planned.filter((s) => s.pin).map((s) => s.code)
  const todayStopSig = `${p.today}:${todayPinnedCodes.join(',')}`
  const missingStopsFromMap = todayMapPack
    ? todayPinnedCodes.filter((c) => !todayMapPack.stopCodes.includes(c))
    : []
  const showMorningMapPrompt =
    tab === 0 &&
    today &&
    f.online &&
    count === 0 &&
    todayPinnedCodes.length > 0 &&
    !todayMapPack &&
    dismissedBeatDay !== p.today
  const showNewStopMapPrompt =
    tab === 0 &&
    today &&
    f.online &&
    Boolean(todayMapPack) &&
    missingStopsFromMap.length > 0 &&
    dismissedStopSig !== todayStopSig

  function handleNavigate(shop: Shop) {
    if (!shop.pin) return
    if (f.online) {
      window.open(directions(shop), '_blank', 'noopener,noreferrer')
      return
    }
    setOfflineNavShop(shop)
    setPanel('nav-offline')
  }

  async function downloadTodayMap() {
    setBeatMapBusy(true)
    try {
      await installBeatMapPack(p.today)
      setMapRevision((n) => n + 1)
      setNotice("Today's beat offline map saved")
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not save offline map')
    } finally {
      setBeatMapBusy(false)
    }
  }
  return (
    <>
      <a className="skip-link" href="#field-main">Skip to main content</a>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => go(0)}>
            <img src="/mark.svg" alt="" />
            Intersect
          </button>
          <nav aria-label="BDM sections">
            {tabs.map(([name, Icon], i) => (
              <button key={name} aria-label={name} aria-current={tab===i?'page':undefined}
                className={tab === i ? 'active' : ''} onClick={() => go(i)}>
                <Icon />
                {i===3?'Cover':name}
                {i === 2 && followCount > 0 && <b aria-label={`${followCount} open follow-ups`}>{followCount}</b>}
                {i === 3 && cover.unread > 0 && <b aria-label={`${cover.unread} new cover updates`}>{cover.unread}</b>}
              </button>
            ))}
          </nav>
          <div className="controls">
            <button className="sync" onClick={() => { void f.refreshStorage(); setPanel('sync') }}
              aria-label={`Sync status: ${!f.online ? 'Offline' : errors ? 'Sync issue' : f.pending ? f.pending + ' pending' : 'Synced'}${f.pending && (!f.online || errors) ? ', ' + f.pending + ' pending' : ''}`}>
              {!f.online || errors ? <CloudOff /> : f.pending ? <RefreshCw /> : <CloudCheck />}
              <span>{syncLabel}</span>
            </button>
            <button className="user" aria-label="Profile" onClick={() => setPanel('profile')}>
              <span>
                {reps.name
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap" id="field-main" tabIndex={-1}>
        <div className="heading">
          <div>
            <div className="eyeline">
              <MapPin />
              {reps.territory} territory <i /> {reps.name}
            </div>
            <h1>
              {tab === 0
                ? today
                  ? "Today's beat"
                  : displayDate(day, { weekday: 'long' }) + '’s beat'
                : tabs[tab][0]}
            </h1>
          </div>
          {(tab===0||tab===3)&&<div className="heading-actions">
            <button className={tab===3?'primary':undefined} onClick={()=>setPanel('cover')}><Users/>Request cover</button>
            {tab===0&&<button className="primary" onClick={() => schedule()} disabled={day < p.today}><Plus/>Add stop</button>}
          </div>}
        </div>
        {p.managerIssue && <p className="alert" role="status">Manager updates are temporarily unavailable. You can still use your beat. Intersect will retry automatically.</p>}
        {tab!==3&&cover.latest&&<button className="alert" onClick={()=>{setCoverView(cover.latest!.tab);go(3)}}>
          <span>{cover.latest.message}
            {cover.unread>1&&` · ${cover.unread-1} more`}</span><ArrowRight/>
        </button>}
        {tab===0 && p.threads?.filter(t=>t.category==='Cover' && t.due===day && t.owner===p.rep.code &&
          !['Cancelled','Resolved','Confirmed'].includes(t.state)).map(t=>
          <button className="alert" key={t.thread} onClick={()=>go(3)}>
            {t.rep===reps.code?'Cover visit':'Covered by '+(t.rep_name||'assigned BDM')} · {outletName(t.code)}
            <ChevronRight/>
          </button>)}
        {f.sessionExpired && !f.online && (
          <p className="alert">
            Offline · Session expired — drafts and visits stay on this device. Sign in when online to sync.
          </p>
        )}
        {errors && (
          <button className="alert" onClick={() => setPanel('sync')}>
            {errors}
            <ChevronRight />
          </button>
        )}
        {showMorningMapPrompt && (
          <div className="map-prompt card">
            <div>
              <strong><MapIcon size={16} /> Download today's beat map?</strong>
              <small>Saves {todayPinnedCodes.length} pinned stops and road routes for offline use. Auto-clears after today.</small>
            </div>
            <div className="map-prompt-actions">
              <button type="button" className="primary" disabled={beatMapBusy} onClick={() => void downloadTodayMap()}>
                <Download size={15} /> {beatMapBusy ? 'Saving…' : 'Download'}
              </button>
              <button type="button" onClick={() => { setDismissedBeatDay(p.today); void setPref('dismissedBeatDay', p.today) }}>
                Later
              </button>
            </div>
          </div>
        )}
        {showNewStopMapPrompt && (
          <div className="map-prompt card">
            <div>
              <strong><MapIcon size={16} /> New stop added to today's beat</strong>
              <small>Update your offline map and route to include {missingStopsFromMap.length} new {missingStopsFromMap.length === 1 ? 'stop' : 'stops'}.</small>
            </div>
            <div className="map-prompt-actions">
              <button type="button" className="primary" disabled={beatMapBusy} onClick={() => void downloadTodayMap()}>
                <RefreshCw size={15} /> {beatMapBusy ? 'Updating…' : 'Update'}
              </button>
              <button type="button" onClick={() => { setDismissedStopSig(todayStopSig); void setPref('dismissedStopSig', todayStopSig) }}>
                Ignore
              </button>
            </div>
          </div>
        )}
        {f.draft && (
          <button
            className="alert"
            onClick={() => {
              setCode(f.draft!.code)
              setPanel('visit')
            }}
          >
            Resume visit · {outletName(f.draft.code)}
            <ArrowRight />
          </button>
        )}
        {tab === 0 && (
          <div className="layout">
            <div className="column">
              {next && today && (
                <section className="hero">
                  <RouteArt />
                  <div className="up">
                    <span />
                    Next stop <i /> {planned.indexOf(next) + 1} of {planned.length}
                  </div>
                  <h2>
                    <button onClick={() => open(next)}>{next.name}</button>
                  </h2>
                  <p>
                    {next.type} <i /> {next.territory || reps.territory}
                  </p>
                  <div className="priority">
                    <Compass />
                    {next.gap > 0 && !next.recovery
                      ? money(next.gap) + ' below the 3-month average'
                      : next.reason}
                  </div>
                  <div className="row">
                    <button onClick={() => start(next)}>
                      {f.draft?.code === next.code ? 'Resume visit' : 'Start visit'}
                      <ArrowRight />
                    </button>
                    {next.pin && (
                      <button
                        type="button"
                        className="button"
                        onClick={() => handleNavigate(next)}
                      >
                        <Navigation />
                        Navigate
                      </button>
                    )}
                  </div>
                </section>
              )}
              <section className="card route">
                <div className="sectionTitle">
                  <h2>
                    {today ? 'Route' : 'Planned stops'} <span>{planned.length}</span>
                  </h2>
                  <button className="link" disabled={day < p.today} onClick={() => schedule()}>
                    <SlidersHorizontal />
                    Edit beat
                  </button>
                </div>
                {planned.map((s, i) => (
                  <ShopRow
                    key={s.code}
                    num={i + 1}
                    shop={s}
                    open={() => open(s)}
                    entry={finished(s)}
                    time={p.appointments[s.code]}
                  />
                ))}
                {!planned.length && <p className="empty">No stops scheduled for this day.</p>}
              </section>
            </div>
            <aside className="column">
              <section className="card calendar">
                <MonthCalendar
                  selectedDay={day}
                  today={p.today}
                  loadedDays={p.days}
                  coverStopDays={coverStopDays}
                  busy={f.busy}
                  onSelectDate={selectDate}
                />
                <div className="calendar-footer">
                  <small>{displayDate(day,{weekday:'long',day:'numeric',month:'short'})}{today?' · Today':''}</small>
                  {!today&&<button className="link" disabled={f.busy} onClick={()=>void selectDate(p.today)}>Back to today</button>}
                </div>
              </section>
              <section className="card progress">
                <h3>{today ? 'Daily progress' : 'Beat overview'}</h3>
                <div className="progressBody">
                  <div
                    className="ring"
                    style={{
                      background:
                        'conic-gradient(#6947dd ' +
                        (planned.length ? (count / planned.length) * 360 : 0) +
                        'deg,#eeeafa 0)',
                    }}
                  >
                    <div>
                      <strong>
                        {count}
                        <em> / {planned.length}</em>
                      </strong>
                      <small>Visited</small>
                    </div>
                  </div>
                  <div className="metrics">
                    <span>
                      <CircleCheck />
                      Conversations{' '}
                      <b>
                        {
                          doneToday.filter((e) => ['Owner', 'Staff'].includes(e.data.outcome))
                            .length
                        }
                      </b>
                    </span>
                    <span>
                      <NotebookPen />
                      Units requested{' '}
                      <b>{doneToday.reduce((sum, e) => sum + e.data.quantity, 0)}</b>
                    </span>
                    <span>
                      <CalendarRange />
                      Follow-ups due <b>{beatFollowUps.filter(item=>item.due===day).length}</b>
                    </span>
                  </div>
                </div>
              </section>
              <section className="card calls">
                <div className="sectionTitle">
                  <h3>{beatFollowUps.length ? 'Open follow-ups' : 'Recovery calls'}</h3>
                  <button
                    className="link"
                    onClick={() => {
                      if (beatFollowUps.length) {
                        setActivityView('followups')
                        go(2)
                      } else {
                        go(1)
                        setFilter('Restart billing')
                      }
                    }}
                  >
                    View all
                  </button>
                </div>
                {beatFollowUps.length
                  ? beatFollowUps.slice(0, 3).map(item => (
                      <button
                        className="call"
                        key={item.key}
                        onClick={item.open}
                      >
                        <span className="tile">
                          <ListChecks />
                        </span>
                        <span className="grow">
                          <strong>{outletName(item.code)}</strong>
                          <small>
                            {item.note}{item.due?' · Due '+displayDate(item.due):''}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))
                  : focus.map((s) => (
                      <button key={s.code} className="call" onClick={() => open(s)}>
                        <span className="tile">
                          <PhoneCall />
                        </span>
                        <span className="grow">
                          <strong>{s.name}</strong>
                          <small>
                            No billing in {periodName(s.period)} · {s.territory || reps.territory}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                {!beatFollowUps.length && !focus.length && (
                  <small>No additional recovery calls today.</small>
                )}
              </section>
            </aside>
          </div>
        )}
        {tab === 1 && (
          <section className="card directory">
            <div className="directory-controls">
            <div className="outlet-groups cover-switch" aria-label="Outlet assignment">
              <button aria-pressed={outletGroup==='regular'} onClick={()=>{setOutletGroup('regular');setFilter('');setVisitFilter('all')}}>My outlets</button>
              <button aria-pressed={outletGroup==='temporary'} onClick={()=>{setOutletGroup('temporary');setFilter('');setVisitFilter('all')}}>
                Temporary <span>{p.shops.filter(s=>s.cover).length}</span></button>
            </div>
            <div className="toolbar">
              <label>
                <Search />
                <input
                  type="search"
                  aria-label="Search outlets"
                  placeholder="Search by name, owner or territory"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <select
                value={filter}
                aria-label="Filter by reason"
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">All priorities</option>
                {[...new Set(p.shops.filter(s=>!!s.cover===(outletGroup==='temporary')).map(s=>s.reason))].map(x=>(
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <div className="chips outlet-filters" aria-label="Outlet visit status">
              {[['all','All outlets'],['visited','Visited this week'],['unvisited','Unvisited this week']].map(([value,label])=>(
                <button key={value} type="button" aria-pressed={visitFilter===value} onClick={()=>setVisitFilter(value)}>{label}</button>
              ))}
            </div>
            <div className="directory-summary">
              <small className="directory-count" aria-live="polite">
                {filtered.length} {filtered.length===1?'outlet':'outlets'}{outletGroup==='regular'&&' · Priority order'}
              </small>
              {(query||filter||visitFilter!=='all')&&<button type="button" className="link" onClick={()=>{
                setQuery('');setFilter('');setVisitFilter('all')
              }}>Clear filters</button>}
            </div>
            </div>
            {filtered.map((s) => (
              <ShopRow key={s.code} shop={s} open={() => open(s)} />
            ))}
            {!filtered.length&&<p className="directory-empty">{outletGroup==='temporary'&&!p.shops.some(s=>s.cover)
              ?'No upcoming temporary assignments.':'No outlets match these filters.'}</p>}
          </section>
        )}
        {tab === 2 && (
          <div className="activity-stack">
            <div className="card activity-switcher">
              <div className="cover-switch" role="tablist" aria-label="Activity view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activityView === 'followups'}
                  aria-pressed={activityView === 'followups'}
                  onClick={() => setActivityView('followups')}
                >
                  Follow-ups {followCount > 0 && <span>{followCount}</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activityView === 'visits'}
                  aria-pressed={activityView === 'visits'}
                  onClick={() => setActivityView('visits')}
                >
                  Visit history {records.length > 0 && <span>{records.length}</span>}
                </button>
              </div>
            </div>
            {activityView === 'followups' && <ManagerInbox pack={p} field={f} open={open}
              selection={conversation} select={setConversation}/>}
            {(activityView === 'visits' || (activityView === 'followups' && (actions.length > 0 || !managerInbox))) && (
              <section className="card directory">
                {activityView === 'followups' && actions.length > 0 && (
                  <h3 className="directory-title">Outlet follow-ups</h3>
                )}
                {activityView==='visits'&&records.length>0&&<div className="history-search">
                  <label className="toolbar-search"><Search/><input type="search" aria-label="Search visit history"
                    placeholder="Find a visit by outlet, date or outcome" value={historyQuery}
                    onChange={event=>{setHistoryQuery(event.target.value);setHistoryLimit(30)}}/></label>
                  <small role="status">{matchingHistory.length} {matchingHistory.length===1?'visit':'visits'}</small>
                </div>}
                {activityRows.map((e) => (
                  <button
                    key={e.id}
                    className="call"
                    onClick={() => {
                      setEvent(e.id)
                      setPanel(activityView === 'followups' ? 'task' : 'activity')
                    }}
                  >
                    <span className="tile">{activityView === 'followups' ? <ListChecks /> : <History />}</span>
                    <span className="grow">
                      <strong>{outletName(e.data.code)}</strong>
                      <small>
                        {activityView === 'followups'
                          ? e.data.action + ' · ' + e.data.assignee
                          : displayDate(e.data.started) + ' · ' + e.data.outcome}
                      </small>
                    </span>
                    <span className={'badge ' + (e.result.cancelled || e.result.status === 'Auto-cancelled' ? 'rose' : 'lilac')}>
                      {activityView === 'followups' && e.data.due ? displayDate(e.data.due) :
                        e.survey_archived?'Survey archived':e.result.status}
                    </span>
                    <ChevronRight />
                  </button>
                ))}
                {!activityRows.length && (
                  <div className="empty">
                    {activityView === 'followups' ? <ListChecks /> : <History />}
                    <h3>{activityView === 'followups' ? 'No open follow-ups' : historyQuery.trim()?'No matching visits':'No new visits yet'}</h3>
                    <p>
                      {activityView === 'followups'
                        ? 'Agreed next steps will appear here.'
                        : historyQuery.trim()?'Try a different outlet, date or outcome.':'Finish your first visit to see its receipt here.'}
                    </p>
                    {activityView==='visits'&&historyQuery.trim()?<button onClick={()=>setHistoryQuery('')}>Clear search</button>:
                      <button onClick={() => go(0)}>My beat</button>}
                  </div>
                )}
                {activityView==='visits'&&matchingHistory.length>historyLimit&&<div className="list-footer">
                  <button type="button" onClick={()=>setHistoryLimit(limit=>limit+30)}>Show more visits</button>
                </div>}
              </section>
            )}
          </div>
        )}
        {tab === 3 && <CoverSection pack={p} updates={cover} open={open} view={coverView} setView={setCoverView}/>}
      </main>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {panel && (
        <Sheet
          key={panel}
          fullScreen={panel==='report'}
          close={close}
          title={
            panel === 'cover' ? 'Request temporary cover' :
            panel === 'profile'
              ? reps.name
              : panel === 'nav-offline'
                ? "You're offline"
                : panel === 'sync'
                ? 'Sync status'
                : panel === 'edit'
                  ? 'Edit beat'
                  : panel === 'task'
                    ? 'Follow-up'
                    : panel === 'activity'
                      ? 'Visit receipt'
                      : current?.name || 'Outlet'
          }
          subtitle={
            panel==='report' ? `Six-month visit report · ${current?.territory || reps.territory}` : current?.territory || reps.territory
          }
        >
          {panel==='cover'&&<CoverForm pack={p} done={()=>{close();setCoverView('requests');go(3);
            setNotice('Cover request sent to the manager.');void f.sync()}}/>}
          {panel === 'nav-offline' && offlineNavShop && (
            <div className="fields">
              <p>
                Google Maps isn't available without an internet connection. Open <strong>{offlineNavShop.name}</strong> in Intersect Offline Maps instead?
              </p>
              {offlineNavShop.pin && (
                <div className="box">
                  <strong>Coordinates</strong>
                  <small>{offlineNavShop.pin[0].toFixed(6)}, {offlineNavShop.pin[1].toFixed(6)}</small>
                  <small>{todayMapPack ? "Today's offline map & routes ready." : 'Direct bearing & GPS tracking available. Download area map when online for full roads.'}</small>
                </div>
              )}
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const s = offlineNavShop
                  close()
                  setMapViewShop(s)
                }}
              >
                <MapIcon /> Open offline map
              </button>
              {offlineNavShop.pin && (
                <div className="split">
                  <button
                    type="button"
                    onClick={async () => {
                      const text = `${offlineNavShop.pin![0].toFixed(6)}, ${offlineNavShop.pin![1].toFixed(6)}`
                      try { await navigator.clipboard.writeText(text); setNotice('Coordinates copied') }
                      catch { setNotice(text) }
                    }}
                  >
                    <Copy size={15} /> Copy coords
                  </button>
                  <a
                    className="button"
                    href={`geo:${offlineNavShop.pin[0]},${offlineNavShop.pin[1]}?q=${offlineNavShop.pin[0]},${offlineNavShop.pin[1]}(${encodeURIComponent(offlineNavShop.name)})`}
                  >
                    <MapPin size={15} /> Map app
                  </a>
                </div>
              )}
              <button type="button" onClick={close}>Cancel</button>
            </div>
          )}
          {panel === 'profile' && (
            <div className="fields profile-sheet">
              <strong>{reps.territory} territory</strong>
              <OfflineMapsPanel
                today={p.today}
                online={f.online}
                beatStopCodes={todayPinnedCodes}
                territory={reps.territory}
                onChanged={() => setMapRevision((n) => n + 1)}
                openMap={() => {
                  const first = next || planned.find((s) => s.pin) || p.shops.find((s) => s.pin)
                  if (!first) { setNotice('No pinned outlet available yet.'); return }
                  close()
                  setMapViewShop(first)
                }}
              />
              <StoragePanel
                pending={f.pending}
                outletsCount={p.shops.length}
                revision={mapRevision}
                onChanged={() => setMapRevision((n) => n + 1)}
              />
              <div className="profile-signout">
                <button disabled={f.busy} onClick={() => f.logout().catch((err) => setFormError(String(err)))}>
                  Sign out
                </button>
                {(f.draft || !!f.pending) && (
                  <small>Drafts and pending visits stay with this account on this device.</small>
                )}
              </div>
            </div>
          )}
          {panel === 'sync' && (
            <div className="fields">
              <p>Connection · <strong>{f.online ? 'Online' : 'Offline'}</strong></p>
              <p>Last received {new Date(p.synced).toLocaleString('en-IN')}</p>
              <p>
                {f.pending} pending · {p.shops.length} outlets cached
              </p>
              {f.storageInfo && (
                <small>
                  Device storage · {formatBytes(f.storageInfo.usage)} used
                  {f.storageInfo.quota > 0 ? ` of ${formatBytes(f.storageInfo.quota)}` : ''}
                  {f.storageInfo.persisted ? ' · Protected from cleanup' : ''}
                </small>
              )}
              <small>
                {navigator.serviceWorker?.controller
                  ? 'Offline shell active'
                  : 'Open the production build online to prepare offline access.'}
              </small>
              {f.error && <p role="status">{f.error}</p>}
              <button className="primary" disabled={f.busy||sharing} onClick={async ()=>{
                setOfferLocation(false);setLocationStatus('')
                if(await f.sync())setOfferLocation(true)
              }}>
                Sync now
              </button>
              {offerLocation&&<section className="cover-location">
                <strong>Share location for cover planning?</strong>
                <small>A one-time location helps the manager find nearby BDMs.</small>
                <div className="heading-actions"><button disabled={sharing} onClick={async()=>{
                  const attempt=new AbortController()
                  locationShare.current=attempt
                  setSharing(true)
                  try{await shareCoverLocation(reps.code,attempt.signal);setOfferLocation(false);setLocationStatus('Location shared.')}
                  catch(e){if(!attempt.signal.aborted)setLocationStatus((e as Error).message)}
                  finally{setSharing(false)}
                }}>{sharing?'Reading location…':'Share location'}</button>
                  <button onClick={()=>{locationShare.current?.abort();setOfferLocation(false)}}>Skip</button></div>
              </section>}
              {locationStatus&&<p role="status">{locationStatus}</p>}
              {f.rejected?.data.kind==='visit_note'&&<div className="box fields">
                <strong>Survey notes from an earlier draft</strong>
                <textarea readOnly aria-label="Unsent survey notes" rows={5} value={[
                  f.rejected.data.review,f.rejected.data.blocker,
                  ...f.rejected.data.questions.map(q=>q.question+'\n'+q.answer)
                ].join('\n\n')}/>
                <small>Copy these notes before clearing this change. Request an edit from the visit report to submit them.</small>
              </div>}
              {f.rejected && (
                <button onClick={() => f.recover().catch((err) => setFormError(String(err)))}>
                  {f.rejected.data.kind === 'visit'
                    ? 'Return to draft'
                    : f.rejected.data.kind === 'reply'
                    ? 'Keep note and refresh thread'
                    : 'Discard rejected change and refresh'}
                </button>
              )}
            </div>
          )}
          {panel === 'details' && current && (
            <Detail
              pack={p}
              shop={current}
              start={(call) => start(current, call)}
              plan={() => schedule(current)}
              onNavigate={handleNavigate}
              onOpenOfflineMap={(s) => { close(); setMapViewShop(s) }}
              visitEnabled={current.cover?coverDays(current).includes(p.today)||f.draft?.code===current.code:
                !p.threads?.some(t=>t.category==='Cover'&&t.code===current.code&&t.due===p.today&&t.owner===p.rep.code&&
                  !['Cancelled','Confirmed','Resolved'].includes(t.state))||f.draft?.code===current.code}
              report={() => {setReportFromVisit(false);setPanel('report')}}
              openConversation={openConversation}
            />
          )}
          {panel==='report'&&current&&<OutletReport shop={current} pack={p} fromVisit={reportFromVisit}
            field={f} openConversation={openConversation}
            back={()=>setPanel(reportFromVisit?'visit':'details')}/>}
          {panel === 'edit' && (
            <Planner
              pack={p}
              field={f}
              day={day}
              initial={code}
              done={() => {
                close()
                setNotice('Beat saved')
              }}
            />
          )}
          {panel === 'visit' && current && f.draft && (
            <VisitForm
              field={f}
              shop={current}
              shopCodes={p.shops.map(s=>s.code)}
              report={shops.has(current.code)?()=>{setReportFromVisit(true);setPanel('report')}:undefined}
              done={(saved) => {
                close()
                setNotice(saved ? 'Saved · View receipt in Activity' : 'Draft discarded')
              }}
            />
          )}
          {(panel === 'task' || panel === 'activity') && entry && (
            <div className="fields">
              <h3>{outletName(entry.data.code)}</h3>
              <small>
                {displayDate(entry.data.started)} · {entry.data.outcome} · {entry.result.status}
              </small>
              {entry.data.action && (
                <div className="box">
                  {entry.data.action}
                  <small>
                    {entry.data.assignee} · {entry.data.due}
                  </small>
                </div>
              )}
              {panel === 'activity' && (
                <>
                  {(entry.result.cancelled || entry.result.status === 'Auto-cancelled') && (
                    <p role="alert">Auto-cancelled · {entry.result.cancel_reason || 'Shop card code mismatch.'}</p>
                  )}
                  {p.threads?.filter(t => t.visit === entry.id).map(t => (
                    <div key={t.thread} className="box">{t.category} · {t.state}
                      <small>{t.messages.at(-1)?.note}</small>
                    </div>
                  ))}
                  {!entry.survey_archived&&<p>
                    {entry.data.blocker} {entry.data.review}
                  </p>}
                  {entry.data.outcome==='Cover request'&&!p.threads?.some(t=>t.visit===entry.id)&&
                    <p>{entry.result.status==='Saved on device'?'Request saved on this device':'Awaiting manager review'}</p>}
                  {!entry.survey_archived&&entry.data.questions?.map((item,i)=><p key={i}><strong>{item.question}</strong> · {item.answer}</p>)}
                  {['Owner','Staff'].includes(entry.data.outcome)&&!entry.result.cancelled&&
                    !['Saved on device','Auto-cancelled'].includes(entry.result.status)&&
                    <SurveyPermission key={entry.id} id={entry.id} pack={p} field={f} open={openConversation}/>}
                  <p>
                    {entry.data.quantity
                      ? entry.data.quantity + ' × ' + entry.data.order
                      : entry.data.no_order}
                  </p>
                  <p>
                    Payment · {entry.data.payment}{' '}
                    {entry.data.amount ? money(entry.data.amount) : ''} {entry.data.reference}
                  </p>
                  <p>
                    {[entry.result.proximity, entry.result.card, entry.data.exception]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {p.events.map((e) =>
                    e.data.kind === 'resolve' && e.data.visit === entry.id ? (
                      <p key={e.id}>Resolved · {e.data.note}</p>
                    ) : null,
                  )}
                </>
              )}
              {panel === 'task' && entry.data.assignee === 'BDM' && (
                <form
                  className="fields"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const note = String(new FormData(e.currentTarget).get('note'))
                    if (note.trim()) {
                      await f.submit({ kind: 'resolve', visit: entry.id, note })
                      close()
                    }
                  }}
                >
                  <input name="note" required maxLength={500} placeholder="How was it resolved?" />
                  <button className="primary">Mark resolved</button>
                </form>
              )}
              {shops.has(entry.data.code)&&<button onClick={() => open(shops.get(entry.data.code)!)}>Open outlet</button>}
            </div>
          )}
          {formError && <p role="alert">{formError}</p>}
        </Sheet>
      )}
      {mapViewShop && (
        <Suspense fallback={<div className="omap-loading">Opening offline map…</div>}>
          <OfflineMapView
            target={mapViewShop}
            stops={planned.filter((s) => s.pin)}
            allShops={p.shops}
            today={p.today}
            online={f.online}
            territory={reps.territory}
            lastVisitFix={lastVisitFix}
            close={() => setMapViewShop(null)}
            startVisit={(shop) => start(shop)}
          />
        </Suspense>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
