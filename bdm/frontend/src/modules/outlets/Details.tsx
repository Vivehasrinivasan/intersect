import { ArrowUpRight, Map as MapIcon, Navigation, Phone, Store } from 'lucide-react'
import {
  comparison,
  coverDays,
  displayDate,
  money,
  tasks,
  visits,
  type Pack,
  type Shop,
} from '../../shared/models'

export function Detail({
  shop: s,
  pack,
  start,
  plan,
  visitEnabled,
  report,
  openConversation,
  onNavigate,
  onOpenOfflineMap,
}: {
  shop: Shop
  pack: Pack
  start: (call?: boolean) => void
  plan: () => void
  visitEnabled: boolean
  report: () => void
  openConversation: (key:string)=>void
  onNavigate: (shop: Shop) => void
  onOpenOfflineMap: (shop: Shop) => void
}) {
  const { current, prior, prev } = comparison(s)
  const last = visits(pack).filter((e) => e.data.code === s.code)
  const threads=pack.threads?.filter(t=>t.code===s.code&&!['Cover','Cover request'].includes(t.category)) || []
  const localTasks=tasks(pack).filter(e=>e.data.code===s.code)
  return (
    <div className="fields">
      <div className="row outlet-identity">
        <Store />
        <div>
          <strong>{s.type}</strong>
          <small>
            {s.owner} · {s.territory || pack.rep.territory}
          </small>
        </div>
      </div>
      {s.cover&&<div className="cover-detail"><strong>Temporary cover</strong>
        <small>{coverDays(s).filter(day=>day>=pack.today).map(day=>displayDate(day,{dateStyle:'medium'})).join(' · ')}</small>
        <small>Primary BDM {s.primary_name} · Covering BDM {pack.rep.name}</small>
      </div>}
      <div className="outlet-primary-actions">
        <button className="primary" onClick={() => start()} disabled={!visitEnabled}>
          Start visit <ArrowUpRight />
        </button>
        <button type="button" onClick={report}>Open six-month visit report</button>
      </div>
      {!visitEnabled&&<small>{s.cover?'You can log a visit on its assigned date.':'Another BDM is covering this outlet today.'}</small>}
      <div className="outlet-actions">
        {s.phone ? (
          <a className="button" href={'tel:+91' + s.phone}>
            <Phone />
            Call owner
          </a>
        ) : (
          <small>Phone needs review</small>
        )}
        <button onClick={() => start(true)} disabled={!visitEnabled}>Log call</button>
        {!s.cover&&<button onClick={plan} disabled={!s.eligible}>Schedule</button>}
        {s.pin ? (
          <button type="button" onClick={() => onNavigate(s)}>
            <Navigation />
            Navigate
          </button>
        ) : (
          <small>Pin unavailable</small>
        )}
      </div>
      {s.pin && (
        <button type="button" className="link offline-map-link" onClick={() => onOpenOfflineMap(s)}>
          <MapIcon size={15} /> Open in Intersect offline map
        </button>
      )}
      <div className="box">
        <strong>
          {s.reason} · {s.score.toFixed(1)} / 100
        </strong>
        <p>
          {s.gap > 0 ? money(s.gap) + ' below the prior three-month average. ' : ''}
          {s.age === null
            ? 'No visit history.'
            : s.age + ' days since last supported or legacy visit.'}
        </p>
        <small>
          Value {Math.round(s.current_rank * 45)}/45 · Decline {Math.round(s.gap_rank * 40)}/40 ·
          Recency {Math.round(15 * Math.min(1, (s.age ?? 30) / 30))}/15
        </small>
      </div>
      <section className="outlet-billing">
      <h3>Recent billing</h3>
      <div className="split">
        {[prior, current].map((b, i) => (
          <div key={i}>
            <small>{[prev, s.period][i]}</small>
            <strong>{b ? money(b.value) : 'No invoice row'}</strong>
            {b&&<small>{b.units} units</small>}
          </div>
        ))}
      </div>
      <small>Account · {s.status || 'unknown'} · Balance unavailable</small>
      </section>
      {(threads.length>0||localTasks.length>0)&&<details>
        <summary>Outlet follow-ups ({threads.length+localTasks.length})</summary>
        <div className="fields">
          {threads.map(t=><button className="outlet-thread" key={t.thread} onClick={()=>openConversation(t.thread)}>
            <span><strong>{t.category} · {t.archived?'Archived':t.edit_requested?'Edit requested':t.state}</strong>
              {t.messages.at(-1)?.note&&<small>{t.messages.at(-1)!.note}</small>}</span>
            {t.due&&<small>Due {displayDate(t.due)}</small>}
          </button>)}
          {localTasks.map(e=><div className="box" key={e.id}>{e.data.action}
            {e.data.due&&<small>Due {displayDate(e.data.due)}</small>}</div>)}
        </div>
      </details>}
      <details><summary>Recent and historical visit notes</summary>
      {last.map((e) => (
        <div className="log" key={e.id}>
          <strong>
            {displayDate(e.data.started)} · {e.data.outcome}
          </strong>
          <small>
            {e.survey_archived?'Survey archived':[e.result.status,e.data.blocker||e.data.action].filter(Boolean).join(' · ')}
          </small>
        </div>
      ))}
      {s.history.map((h, i) => (
        <div className="log" key={i}>
          <strong>
            {displayDate(h.day)} · {h.purpose || 'Visit'}
          </strong>
          <small>Legacy report · {h.note || 'No remarks'}</small>
        </div>
      ))}
      {!last.length && !s.history.length && <small>No visits recorded</small>}
      </details>
    </div>
  )
}
