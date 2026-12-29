import { Sheet } from './shared/Sheet'
import { SignIn } from './modules/auth/SignIn'
import { ShopRow } from './modules/outlets/ShopRow'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CloudCheck,
  CloudOff,
  Compass,
  History,
  ListChecks,
  MapPin,
  Navigation,
  NotebookPen,
  PhoneCall,
  Plus,
  RefreshCw,
  Route,
  Search,
  SlidersHorizontal,
  Store,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import {
  type Pack,
  type Shop,
  directions,
  displayDate,
  localDay,
  money,
  periodName,
  shift,
  tasks,
  visits,
} from './shared/models'
import { type Field, useField } from './shared/sync'
import { Detail } from './modules/outlets/Details'
import { VisitForm, beginVisit } from './modules/visits/VisitForm'
import { Planner } from './modules/planning/Planner'
import RouteArt from './modules/planning/RouteArt'
import { ManagerInbox, active } from './modules/coordination/ManagerInbox'

const tabs = [
  ['My beat', Route],
  ['Outlets', Store],
  ['Follow-ups', ListChecks],
  ['Activity', History],
] as const
type Panel = 'profile' | 'details' | 'visit' | 'edit' | 'sync' | 'task' | 'activity' | null
function App() {
  const field = useField()
  if (field.loginRequired) return <SignIn field={field} />
  if (!field.pack)
    return (
      <div className="signin fields card">
        <img width="48" src="/mark.svg" />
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
  const [code, setCode] = useState('')
  const [eventId, setEvent] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [notice, setNotice] = useState('')
  const [formError, setFormError] = useState('')
  const shops = new Map(p.shops.map((s) => [s.code, s]))
  const day = p.days[date] ? date : p.days[p.today] ? p.today : p.week
  const today = day === p.today
  const records = visits(p)
  const actions = tasks(p)
  const followCount = actions.length + (p.threads || []).filter(active).length
  const planned = p.days[day].map((c) => shops.get(c)!).filter(Boolean)
  const finished = (s: Shop) =>
    records.find(
      (e) =>
        e.data.code === s.code &&
        localDay(e.data.started) === day &&
        !['Call', 'Cover request'].includes(e.data.outcome),
    )
  const remaining = planned.filter((s) => !finished(s))
  const next = remaining[0]
  const count = planned.filter((s) => {
    const e = finished(s)
    return e && e.data.outcome !== 'Skipped'
  }).length
  const current = shops.get(code)
  const entry = records.find((e) => e.id === eventId)
  const reps = p.rep
  const focus = p.shops
    .filter((s) => s.recovery && s.eligible && !planned.includes(s) && !finished(s))
    .slice(0, 3)
  const doneToday = records.filter((e) => localDay(e.data.started) === day)
  const filtered = p.shops.filter(
    (s) =>
      (!filter || s.reason === filter) &&
      [s.name, s.code, s.owner, s.type].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const errors = f.error || formError
  function close() {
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
    if (f.draft && f.draft.code !== s.code) {
      setNotice('Finish the open visit first.')
      close()
      return
    }
    setCode(s.code)
    if (!f.draft) void f.saveDraft(beginVisit(s, call ? 'Call' : 'Owner'))
    setPanel('visit')
  }
  async function changeWeek(offset: number) {
    const week = shift(p.week, offset)
    await f.sync(week)
    setDate(week <= p.today && p.today <= shift(week, 6) ? p.today : week)
  }
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 4000)
      return () => clearTimeout(timer)
    }
  }, [notice])
  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => go(0)}>
            <img src="/mark.svg" />
            Intersect
          </button>
          <nav>
            {tabs.map(([name, Icon], i) => (
              <button key={name} className={tab === i ? 'active' : ''} onClick={() => go(i)}>
                <Icon />
                {name}
                {i === 2 && followCount > 0 && <b>{followCount}</b>}
              </button>
            ))}
          </nav>
          <div className="controls">
            <button className="sync" onClick={() => setPanel('sync')} aria-label="Sync status">
              {errors ? <CloudOff /> : f.pending ? <RefreshCw /> : <CloudCheck />}
              <span>{errors ? 'Sync issue' : f.pending ? f.pending + ' pending' : 'Synced'}</span>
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
      <main className="wrap">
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
          {tab === 0 && (
            <button className="primary" onClick={() => schedule()} disabled={day < p.today}>
              <Plus />
              Add stop
            </button>
          )}
        </div>
        {p.managerIssue && <p className="alert">Manager inbox unavailable. Refresh before checking cover.</p>}
        {tab===0 && p.threads?.filter(t=>t.category==='Cover' && t.due===day &&
          !['Cancelled','Resolved','Confirmed'].includes(t.state)).map(t=>
          <button className="alert" key={t.thread} onClick={()=>go(2)}>
            {t.rep===reps.code?'Cover visit':'Covered by '+t.rep} · {shops.get(t.code)?.name||t.code}
            <ChevronRight/>
          </button>)}
        {errors && (
          <button className="alert" onClick={() => setPanel('sync')}>
            {errors}
            <ChevronRight />
          </button>
        )}
        {f.draft && (
          <button
            className="alert"
            onClick={() => {
              setCode(f.draft!.code)
              setPanel('visit')
            }}
          >
            Resume visit · {shops.get(f.draft.code)?.name}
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
                    {next.type} <i /> {next.code}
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
                      <a
                        className="button"
                        href={directions(next)}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <Navigation />
                        Navigate
                      </a>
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
                <div className="sectionTitle">
                  <h3>
                    <CalendarDays />
                    {displayDate(day, { month: 'long', year: 'numeric' })}
                  </h3>
                  <div className="row">
                    <button
                      aria-label="Previous week"
                      disabled={f.busy || p.week <= p.today}
                      onClick={() => changeWeek(-7)}
                    >
                      <ChevronLeft />
                    </button>
                    <button aria-label="Next week" disabled={f.busy} onClick={() => changeWeek(7)}>
                      <ChevronRight />
                    </button>
                  </div>
                </div>
                <div className="week">
                  {Object.keys(p.days).map((d) => (
                    <button
                      key={d}
                      className={day === d ? 'selected' : d === p.today ? 'today' : ''}
                      onClick={() => setDate(d)}
                    >
                      {displayDate(d, { weekday: 'short' }).slice(0, 2)}
                      <b>{Number(d.slice(-2))}</b>
                    </button>
                  ))}
                </div>
                <button
                  className="link"
                  onClick={() => {
                    setDate(p.today)
                    if (!p.days[p.today]) void f.sync('')
                  }}
                >
                  {today
                    ? 'Today · ' +
                      displayDate(day, { weekday: 'long', day: 'numeric', month: 'short' })
                    : 'Back to today'}
                </button>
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
                      Follow-ups <b>{actions.filter((e) => e.data.due === day).length}</b>
                    </span>
                  </div>
                </div>
              </section>
              <section className="card calls">
                <div className="sectionTitle">
                  <h3>{actions.length ? 'Open follow-ups' : 'Recovery calls'}</h3>
                  <button
                    className="link"
                    onClick={() => {
                      go(actions.length ? 2 : 1)
                      if (!actions.length) setFilter('Restart billing')
                    }}
                  >
                    View all
                  </button>
                </div>
                {actions.length
                  ? actions.slice(0, 3).map((e) => (
                      <button
                        className="call"
                        key={e.id}
                        onClick={() => {
                          setEvent(e.id)
                          setPanel('task')
                        }}
                      >
                        <span className="tile">
                          <ListChecks />
                        </span>
                        <span className="grow">
                          <strong>{shops.get(e.data.code)?.name}</strong>
                          <small>
                            {e.data.action} · {e.data.due}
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
                            No billing in {periodName(s.period)} · {s.code}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                {!actions.length && !focus.length && (
                  <small>No additional recovery calls today.</small>
                )}
              </section>
            </aside>
          </div>
        )}
        {tab === 1 && (
          <section className="card directory">
            <div className="toolbar">
              <label>
                <Search />
                <input
                  aria-label="Search outlets"
                  placeholder="Search by name, owner or code"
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
                {[...new Set(p.shops.map((s) => s.reason))].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <small>
              {filtered.length} outlets · Priority order · Billing through {p.shops[0]?.period}
            </small>
            {filtered.map((s) => (
              <ShopRow key={s.code} shop={s} open={() => open(s)} />
            ))}
          </section>
        )}
        {tab === 2 && <ManagerInbox pack={p} field={f} open={open} />}
        {tab >= 2 && (
          <section className="card directory">
            {(tab === 2 ? actions : records).map((e) => (
              <button
                key={e.id}
                className="call"
                onClick={() => {
                  setEvent(e.id)
                  setPanel(tab === 2 ? 'task' : 'activity')
                }}
              >
                <span className="tile">{tab === 2 ? <ListChecks /> : <History />}</span>
                <span className="grow">
                  <strong>{shops.get(e.data.code)?.name}</strong>
                  <small>
                    {tab === 2
                      ? e.data.action + ' · ' + e.data.assignee
                      : displayDate(e.data.started) + ' · ' + e.data.outcome}
                  </small>
                </span>
                <span className="badge lilac">{tab === 2 ? e.data.due : e.result.status}</span>
                <ChevronRight />
              </button>
            ))}
            {!(tab === 2 ? actions : records).length && !(tab === 2 && p.threads?.length) && (
              <div className="empty">
                <ListChecks />
                <h3>{tab === 2 ? 'No open follow-ups' : 'No new visits yet'}</h3>
                <p>
                  {tab === 2
                    ? 'Agreed next steps will appear here.'
                    : 'Finish your first visit to see its receipt here.'}
                </p>
                <button onClick={() => go(0)}>My beat</button>
              </div>
            )}
          </section>
        )}
      </main>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {panel && (
        <Sheet
          key={panel}
          close={close}
          title={
            panel === 'profile'
              ? reps.name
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
            panel === 'visit' || panel === 'details'
              ? current?.code + ' · ' + reps.territory
              : reps.code
          }
        >
          {panel === 'profile' && (
            <div className="fields">
              <strong>{reps.territory} territory</strong>
              <button disabled={f.busy} onClick={() => f.logout().catch((err) => setFormError(String(err)))}>
                Sign out
              </button>
              {(f.draft || !!f.pending) && (
                <small>Drafts and pending visits stay with this account on this device.</small>
              )}
            </div>
          )}
          {panel === 'sync' && (
            <div className="fields">
              <p>Last received {new Date(p.synced).toLocaleString('en-IN')}</p>
              <p>
                {f.pending} pending · {p.shops.length} outlets cached
              </p>
              <small>
                {navigator.serviceWorker?.controller
                  ? 'Offline shell active'
                  : 'Open the production build online to prepare offline access.'}
              </small>
              <p>{f.error}</p>
              <button className="primary" disabled={f.busy} onClick={() => f.sync()}>
                Sync now
              </button>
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
            />
          )}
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
              done={(saved) => {
                close()
                setNotice(saved ? 'Saved · View receipt in Activity' : 'Draft discarded')
              }}
            />
          )}
          {(panel === 'task' || panel === 'activity') && entry && (
            <div className="fields">
              <h3>{shops.get(entry.data.code)?.name}</h3>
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
                  {p.threads?.filter(t => t.visit === entry.id).map(t => (
                    <div key={t.thread} className="box">{t.category} · {t.state}
                      <small>{t.messages.at(-1)?.note}</small>
                    </div>
                  ))}
                  <p>
                    {entry.data.blocker} {entry.data.review}
                  </p>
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
              <button onClick={() => open(shops.get(entry.data.code)!)}>Open outlet</button>
            </div>
          )}
          {formError && <p role="alert">{formError}</p>}
        </Sheet>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
