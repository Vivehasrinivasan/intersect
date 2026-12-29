import { useState } from 'react'
import { ChevronRight, Users } from 'lucide-react'
import { displayDate, localDay, visits, type CoverRequest, type Pack, type Shop } from '../../shared/models'

const dateLabel = (day:string) => day ? displayDate(day,{dateStyle:'medium'}) : 'Date unavailable'
const closed = (state:string) => ['Cancelled','Resolved','Confirmed'].includes(state)

export function useCoverUpdates(pack:Pack) {
  const storageKey='intersect:cover-seen:'+pack.rep.code
  const [seen,setSeen]=useState<string[]>(()=>{
    try {
      const saved=JSON.parse(localStorage.getItem(storageKey) || '[]')
      return Array.isArray(saved)?saved.filter(item=>typeof item==='string'):[]
    } catch { return [] }
  })
  const assignments=(pack.threads||[]).filter(t=>t.category==='Cover'&&t.rep===pack.rep.code)
  const requests=pack.cover_requests||[]
  const keyFor=(item:{id:string;revision:number}|{thread:string;revision:number}) =>
    ('id' in item ? item.id : item.thread)+':'+item.revision
  const inbox=[
    ...assignments.filter(t=>!closed(t.state)&&!t.completed_by&&t.due>=pack.today).map(t=>({
      key:keyFor(t), date:t.messages.at(-1)?.at||'', tab:'assigned' as const,
      message:(t.outlet_name||'An outlet')+' was assigned to you for '+dateLabel(t.due),
    })),
    ...requests.filter(r=>r.state!=='Pending').map(r=>({
      key:keyFor(r), date:r.created, tab:'requests' as const,
      message:r.state==='Approved'?'Your cover request was approved for '+dateLabel(r.day):
        'Your cover request for '+dateLabel(r.day)+' was '+r.state.toLowerCase(),
    })),
  ].filter(item=>!seen.includes(item.key)).sort((a,b)=>b.date.localeCompare(a.date))
  function markSeen(keys:string[]) {
    if(!keys.length)return
    setSeen(previous=>{
      const next=[...new Set([...previous,...keys])].slice(-500)
      try { localStorage.setItem(storageKey,JSON.stringify(next)) } catch { /* Read for this session. */ }
      return next
    })
  }
  return {assignments,unread:inbox.length,latest:inbox[0],inbox,markSeen}
}

export type CoverTab = 'requests'|'assigned'

function RequestRow({request:r}: {request:CoverRequest}) {
  const outlets=r.shops.filter(shop=>!shop.removed)
  const completed=outlets.filter(shop=>shop.completed).length
  const allCompleted=r.state==='Approved'&&outlets.length>0&&completed===outlets.length
  return <article className="cover-entry">
    <div className="cover-entry-head">
      <div><strong>{dateLabel(r.day)}</strong><small>{r.reason}</small></div>
      <span className={'cover-state '+r.state.toLowerCase()}>
        {allCompleted?'Completed':r.state==='Pending'?'Awaiting review':r.state}
      </span>
    </div>
    {completed>0&&!allCompleted&&<p className="cover-note">{completed} of {outlets.length} outlets completed</p>}
    <ul className="cover-shop-summary">{r.shops.map(s=><li key={s.code}>
      <span>{s.name}<small>{[s.territory,s.type].filter(Boolean).join(' · ')}</small></span>
      <span>{s.completed ? <><span className="cover-state approved">Completed</span>
        <small>Visited by {s.completed.name}{s.completed.territory&&' · '+s.completed.territory}</small></> :
        s.assigned ? <><strong>{s.assigned.name}</strong><small>{s.assigned.territory}</small></> :
        s.removed?'Removed':r.state==='Pending'?'Awaiting assignment':null}</span>
    </li>)}</ul>
    {r.note&&<p className="cover-note"><strong>Manager note</strong> {r.note}</p>}
  </article>
}

export function CoverSection({pack,updates,open,view,setView}:{
  pack:Pack;updates:ReturnType<typeof useCoverUpdates>;open:(shop:Shop)=>void;
  view:CoverTab;setView:(view:CoverTab)=>void
}){
  const shops=new Map(pack.shops.map(shop=>[shop.code,shop]))
  const unread=updates.inbox.filter(item=>item.tab===view)
  const linked=new Set(pack.cover_requests?.map(r=>r.legacy_visit))
  const records=visits(pack)
  const legacy=records.filter(entry=>entry.data.outcome==='Cover request'&&!linked.has(entry.id))
  const current=updates.assignments.filter(t=>!closed(t.state)||t.completed_by).sort((a,b)=>b.due.localeCompare(a.due))
  return <section className="card cover-panel">
    <div className="cover-switch" aria-label="Temporary cover view">
      <button aria-pressed={view==='requests'} onClick={()=>setView('requests')}>My requests</button>
      <button aria-pressed={view==='assigned'} onClick={()=>setView('assigned')}>Assigned to me</button>
      {unread.length>0&&<button className="cover-read" onClick={()=>updates.markSeen(unread.map(item=>item.key))}>Mark updates as read</button>}
    </div>
    {view==='requests'?<>
      {(pack.cover_requests||[]).map(r=><RequestRow key={r.id} request={r}/>)}
      {legacy.map(({id,data})=>{
        const decision=pack.threads?.find(t=>t.category==='Cover request'&&t.visit===id)
        const assignment=pack.threads?.find(t=>t.category==='Cover'&&t.code===data.code&&t.due===data.due&&
          (!closed(t.state)||t.completed_by))
        return <article className="cover-entry" key={id}>
          <div className="cover-entry-head"><div><strong>{shops.get(data.code)?.name||'Outlet name unavailable'}</strong>
            <small>{dateLabel(data.due||'')} · {data.action}</small></div>
            <span className={'cover-state'+(assignment?.completed_by?' approved':'')}>{assignment?.completed_by?'Completed':decision?.decision==='Approve cover'?'Approved':
              decision?.decision==='Decline cover'?'Declined':'Awaiting review'}</span></div>
          {assignment&&<p className="cover-note">Covering BDM <strong>{assignment.rep_name}</strong> · {assignment.rep_territory}</p>}
          {assignment?.completed_by&&<p className="cover-note">Visited by <strong>{assignment.completed_by}</strong></p>}
        </article>
      })}
      {!pack.cover_requests?.length&&!legacy.length&&<div className="cover-empty"><Users/><p>Your requests and manager decisions will appear here.</p></div>}
    </>:<>
      {current.map(t=>{
        const shop=shops.get(t.code)
        const conversations=records.filter(e=>e.data.code===t.code&&
          ['Owner','Staff'].includes(e.data.outcome)&&t.due===localDay(e.data.started))
        const completed=t.completed_by||conversations.some(e=>e.result.cover&&
          (e.result.cover_request||'')===t.visit)
        const pending=conversations.some(e=>e.result.status==='Saved on device')
        const status=completed?'Completed':pending?'Visit pending sync':
          t.due<pack.today?'Past assignment':'Assigned to you'
        return <article className="cover-entry" key={t.thread}>
          <div className="cover-entry-head">
            <div><strong>{shop?.name||t.outlet_name}</strong><small>{[t.outlet_territory,dateLabel(t.due)].filter(Boolean).join(' · ')}</small></div>
            <span className={'cover-state'+(completed?' approved':'')}>{status}</span>
          </div>
          <p className="cover-note">Primary BDM <strong>{t.owner_name}</strong> · {t.owner_territory}</p>
          {t.completed_by&&t.completed_by!==pack.rep.name&&<p className="cover-note">Visited by <strong>{t.completed_by}</strong></p>}
          {t.messages.at(-1)?.note&&<p className="cover-note">{t.messages.at(-1)?.note}</p>}
          {shop&&<button className="cover-open" onClick={()=>open(shop)}>Open outlet <ChevronRight size={16}/></button>}
        </article>
      })}
      {!current.length&&<div className="cover-empty"><Users/><p>No outlets have been assigned to you for cover.</p></div>}
    </>}
  </section>
}
