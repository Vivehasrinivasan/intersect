import { useEffect, useRef, useState } from 'react'
import { ChevronRight, MapPin, X } from 'lucide-react'
import { api, dateLabel, stamp, type CoverCandidates, type CoverDetail, type CoverOutlet,
  type CoverRequest, type Overview, type Row } from '../shared'

const name = (p:{name:string;territory:string}|null) => p ? p.name+' · '+p.territory : 'Former BDM'
const path='cover-requests'

export function CoverDesk({overview,refresh,open}:{overview:Overview;refresh:()=>void;open:(row:Row)=>void}){
  const [rows,setRows]=useState<CoverRequest[]>()
  const [selected,select]=useState('')
  const [error,fail]=useState('')
  const [filter,setFilter]=useState('Pending')
  const [reload,setReload]=useState(0)
  const [linking,setLinking]=useState(false)
  useEffect(()=>{
    if(selected)return
    let live=true
    const load=()=>api<CoverRequest[]>(path).then(data=>{if(live){setRows(data);fail('')}})
      .catch(e=>{if(live)fail(e.message)})
    void load()
    const timer=setInterval(()=>{if(!document.hidden)void load()},15000)
    return()=>{live=false;clearInterval(timer)}
  },[selected,reload])
  const legacy=overview.threads.filter(t=>t.category==='Cover request'&&t.state==='Requested')
  const legacyAssignments=overview.threads.filter(t=>t.category==='Cover'&&!t.visit&&t.state!=='Cancelled')
  const visible=(rows||[]).filter(r=>filter==='All'||r.state===filter)
  return <>
    <section className="card cover-desk">
      <div className="cover-desk-top">
        <div className="cover-tabs" aria-label="Request status">
          {['Pending','Approved','All'].map(status=><button key={status} aria-pressed={status===filter}
            onClick={()=>setFilter(status)}>{status==='Pending'?'Awaiting review':status}
            {status==='Pending'&&<span>{rows?.filter(r=>r.state===status).length??overview.pendingCover}</span>}</button>)}
        </div>
        <button onClick={()=>{setReload(n=>n+1);refresh()}}>Refresh requests</button>
      </div>
      {error&&<p role="alert" className="cover-empty">{error}</p>}
      {!rows&&!error&&<p className="cover-empty">Loading requests…</p>}
      {visible.map(r=><button className="cover-queue-row" key={r.id} onClick={()=>select(r.id)}>
        <span><strong>{name(r.owner)}</strong><small>{r.reason}</small></span>
        <span><strong>{dateLabel(r.day)}</strong><small>{r.shops.filter(s=>!s.removed).length} outlets</small></span>
        <span className={'pill '+(r.state==='Pending'?'warn':'')}>{r.state}</span><ChevronRight size={17}/>
      </button>)}
      {filter!=='Approved'&&legacy.map(t=>{
        const shop=overview.shops.find(s=>s.code===t.code)
        if(!shop)return null
        return <button className="cover-queue-row" key={t.thread} onClick={()=>open({shop,thread:t})}>
          <span><strong>{shop.name}</strong><small>{name(overview.reps.find(p=>p.code===t.rep)||null)}</small></span>
          <span>{dateLabel(t.due)}<small>Single-outlet request</small></span><span className="warn pill">Pending</span><ChevronRight size={17}/>
        </button>
      })}
      {filter!=='Pending'&&legacyAssignments.map(t=>{
        const shop=overview.shops.find(s=>s.code===t.code)
        if(!shop)return null
        return <button className="cover-queue-row" key={t.thread} disabled={linking} onClick={async()=>{
          setLinking(true);fail('')
          try{const item=await api<{id:string}>(path+'/adopt',{thread:t.thread});select(item.id)}
          catch(e){fail((e as Error).message)}finally{setLinking(false)}
        }}>
          <span><strong>{shop.name}</strong><small>{name(overview.reps.find(p=>p.code===t.rep)||null)}</small></span>
          <span>{dateLabel(t.due)}<small>1 outlet</small></span><span className="pill">Approved</span><ChevronRight size={17}/>
        </button>
      })}
      {rows&&!visible.length&&!(filter!=='Approved'&&legacy.length)&&!(filter!=='Pending'&&legacyAssignments.length)&&
        <p className="cover-empty">No requests in this view.</p>}
    </section>
    {selected&&<CoverReview key={selected} id={selected} today={overview.today} close={()=>{select('');refresh()}}
      done={()=>{select('');refresh()}}/>}
  </>
}

function CoverReview({id,today,close,done}:{id:string;today:string;close:()=>void;done:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [row,setRow]=useState<CoverDetail>()
  const [draft,setDraft]=useState<Record<string,string>>({})
  const [checked,setChecked]=useState<Set<string>>(()=>new Set())
  const [bulkRep,setBulkRep]=useState('')
  const [note,setNote]=useState('')
  const [adding,setAdding]=useState(false)
  const [query,setQuery]=useState('')
  const [outlet,setOutlet]=useState<CoverOutlet>()
  const [reload,setReload]=useState(0)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{dialog.current?.showModal()},[])
  useEffect(()=>{
    let live=true
    fail('')
    api<CoverDetail>(path+'/'+id).then(data=>{
      if(!live)return
      setRow(data);setNote(data.note)
      setDraft(Object.fromEntries(data.shops.filter(s=>!s.removed).map(s=>[s.code,s.assigned?.code||''])))
      setChecked(new Set());setBulkRep('')
    }).catch(e=>{if(live)fail(e.message)})
    return()=>{live=false}
  },[id,reload])
  const pool=new Map([...(row?.available||[]),...(row?.shops||[])].map(s=>[s.code,s]))
  const editable=row&&(row.state==='Pending'||row.state==='Approved'||row.state==='Cancelled')&&row.day>=today
  const picked=Object.entries(draft)
  const completed=new Map(row?.shops.filter(shop=>shop.completed).map(shop=>[shop.code,shop.completed]))
  const selectable=picked.filter(([code])=>!completed.has(code)).map(([code])=>code)
  const selected=selectable.filter(code=>checked.has(code))
  const allChecked=selectable.length>0&&selected.length===selectable.length
  function applyBulk(){
    if(busy||!editable||!bulkRep||!selected.length)return
    setDraft(previous=>({...previous,...Object.fromEntries(selected.map(code=>[code,bulkRep]))}))
    setChecked(new Set())
    setBulkRep('')
  }
  async function save(action:'assign'|'decline'){
    if(!row||busy)return
    wait(true);fail('')
    try{
      await api(path+'/'+id,{action,revision:row.revision,note:note.trim(),assignments:action==='assign'?draft:{}})
      done()
    }catch(e){fail((e as Error).message)}
    finally{wait(false)}
  }
  function remove(code:string){
    setDraft(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>id!==code)))
    setChecked(previous=>new Set([...previous].filter(id=>id!==code)))
    if(outlet?.code===code)setOutlet(undefined)
  }
  return <dialog ref={dialog} className="cover-dialog" onCancel={e=>{e.preventDefault();if(!busy)close()}}
    aria-label="Review temporary cover request">
    <div className="cover-review">
      <div className="cover-review-head">
        <div><h2>Review temporary cover</h2>{row&&<p>{name(row.owner)} · {dateLabel(row.day)}</p>}</div>
        <button aria-label="Close" disabled={busy} onClick={close}><X size={21}/></button>
      </div>
      {!row&&!error&&<p>Loading request…</p>}
      {row&&<>
        <p className="cover-reason"><strong>Request reason</strong> {row.reason}</p>
        <div className={'cover-review-layout'+(outlet?' with-candidates':'')}>
          <section className="cover-edit-list">
            <div className="spread"><h3>Outlet assignments</h3>
              {editable&&<button disabled={busy} onClick={()=>{setAdding(!adding);setQuery('')}}>{adding?'Done adding':'Add outlets'}</button>}</div>
            {adding&&<div className="cover-add">
              <input type="search" aria-label="Search outlets to add" placeholder="Find an outlet" value={query} onChange={e=>setQuery(e.target.value)}/>
              <div>{row.available.filter(s=>!(s.code in draft)&&[s.name,s.type,s.territory,s.contact].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
                .sort((a,b)=>a.name.localeCompare(b.name)).map(s=><button key={s.code} disabled={busy} onClick={()=>setDraft({...draft,[s.code]:''})}>
                  <span><strong>{s.name}</strong><small>{s.type} · {s.territory}</small></span><span>Add</span></button>)}</div>
            </div>}
            {editable&&selectable.length>0&&<div className="cover-bulk">
              <label className="cover-checkbox">
                <input type="checkbox" checked={allChecked} disabled={busy}
                  ref={input=>{if(input)input.indeterminate=selected.length>0&&!allChecked}}
                  onChange={e=>setChecked(new Set(e.target.checked?selectable:[]))}/>
                Select all editable outlets
              </label>
              <span className="cover-selection" role="status">{selected.length} of {selectable.length} selected</span>
              <div className="cover-bulk-controls">
                <select aria-label="BDM for selected outlets" value={bulkRep} disabled={busy||!selected.length}
                  onChange={e=>setBulkRep(e.target.value)}>
                  <option value="">Choose BDM for selected outlets</option>
                  {row.team.map(p=><option key={p.code} value={p.code}>{name(p)}</option>)}
                </select>
                <button type="button" disabled={busy||!selected.length||!bulkRep} onClick={applyBulk}>Apply to selected</button>
              </div>
            </div>}
            {picked.map(([code,assignee])=>{
              const s=pool.get(code)
              if(!s)return null
              const finished=completed.get(code)
              const assigned=row.team.find(p=>p.code===assignee)||row.shops.find(x=>x.code===code)?.assigned
              return <article className={'cover-edit-row'+(checked.has(code)?' cover-edit-selected':'')} key={code}>
                <div className="cover-edit-title">
                  {editable&&!finished&&<input type="checkbox" aria-label={'Select '+s.name} checked={checked.has(code)} disabled={busy}
                    onChange={e=>{const isChecked=e.target.checked;setChecked(previous=>{
                      const next=new Set(previous)
                      if(isChecked)next.add(code)
                      else next.delete(code)
                      return next
                    })}}/>}
                  <div><strong>{s.name}</strong><small>{[s.type,s.territory,s.contact].filter(Boolean).join(' · ')}</small></div>
                </div>
                {finished?<small className="cover-completed">Completed by {name(finished)}</small>:editable?<>
                  <select aria-label={'Covering BDM for '+s.name} value={assignee} disabled={busy}
                    onChange={e=>setDraft({...draft,[code]:e.target.value})}>
                    <option value="">Choose BDM</option>
                    {row.team.map(p=><option key={p.code} value={p.code}>{name(p)}</option>)}
                    {assigned&&!row.team.some(p=>p.code===assigned.code)&&<option value={assigned.code}>{name(assigned)}</option>}
                  </select>
                  <div className="cover-row-actions">
                    <button disabled={busy} onClick={()=>setOutlet(s)}><MapPin size={15}/>Find nearby BDMs</button>
                    <button disabled={busy} onClick={()=>remove(code)} aria-label={'Remove '+s.name}>Remove</button>
                  </div>
                </>:<small>{assigned?name(assigned):'Unassigned'}</small>}
              </article>
            })}
            {!picked.length&&<p className="cover-empty">No outlets assigned.</p>}
            {row.shops.some(s=>s.removed)&&<details className="cover-removed"><summary>Previously requested outlets</summary>
              {row.shops.filter(s=>s.removed&&!(s.code in draft)).map(s=><small key={s.code}>{s.name} · {s.territory}</small>)}</details>}
          </section>
          {outlet&&<Nearby key={outlet.code} request={row} outlet={outlet} close={()=>setOutlet(undefined)}
            select={rep=>{setDraft({...draft,[outlet.code]:rep});setOutlet(undefined)}} busy={busy}/>}
        </div>
        {editable||row.state==='Pending'?<label>Manager note
          <textarea rows={2} maxLength={500} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/>
        </label>:row.note&&<p className="cover-reason">{row.note}</p>}
        {!!row.changes.length&&<details className="cover-assignment-history">
          <summary>Assignment history</summary>
          <div className="report-table-wrap"><table className="report-table">
            <thead><tr><th>Time</th><th>Outlet</th><th>Change</th><th>BDM</th></tr></thead>
            <tbody>{row.changes.map((entry,i)=><tr key={entry.at+':'+i}>
              <td>{stamp(entry.at)} IST</td><td>{entry.outlet.name}<small>{entry.outlet.territory}</small></td>
              <td>{entry.change}</td><td>{entry.name}</td>
            </tr>)}</tbody>
          </table></div>
        </details>}
      </>}
      {error&&<div role="alert" className="cover-save-error"><p>{error}</p>
        <button disabled={busy} onClick={()=>{setOutlet(undefined);setAdding(false);setReload(n=>n+1)}}>Reload request</button></div>}
      {row&&(editable||row.state==='Pending')&&<div className="cover-review-footer">
        {row.state==='Pending'&&<small className="cover-footer-hint">{picked.some(([,rep])=>!rep)
          ?'Choose a BDM for each selected outlet.' : !note.trim()?'Add a manager note if you need to decline.':''}</small>}
        {row.state==='Pending'&&<button disabled={busy||!note.trim()} onClick={()=>void save('decline')}>Decline request</button>}
        {editable&&<button className="primary" disabled={busy||picked.some(([,rep])=>!rep)||(row.state==='Pending'&&!picked.length)}
          onClick={()=>void save('assign')}>{busy?'Saving…':row.state==='Pending'?'Approve and assign':'Save assignments'}</button>}
      </div>}
    </div>
  </dialog>
}

function Nearby({request,outlet,close,select,busy}:{
  request:CoverDetail;outlet:CoverOutlet;close:()=>void;select:(rep:string)=>void;busy:boolean
}){
  const [data,setData]=useState<CoverCandidates>()
  const [error,fail]=useState('')
  const [expanded,expand]=useState('')
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let live=true
    api<CoverCandidates>(path+'/'+request.id+'/nearby?outlet='+encodeURIComponent(outlet.code))
      .then(value=>{if(live){setData(value);fail('')}}).catch(e=>{if(live)fail(e.message)})
    return()=>{live=false}
  },[request.id,outlet.code,attempt])
  return <aside className="cover-candidates">
    <div className="spread"><h3>Nearby BDMs</h3><button aria-label="Close nearby BDMs" onClick={close}><X size={17}/></button></div>
    <p>{outlet.name} · {dateLabel(request.day)}</p>
    {error&&<p role="alert">{error} <button onClick={()=>retry(n=>n+1)}>Retry</button></p>}
    {!data&&!error&&<p>Finding BDMs…</p>}
    {data&&<small>{data.mapped?'Distance from a recently shared location. Estimates use a straight line.':
      'This outlet has no map pin. Suggestions use territory and planned workload.'}</small>}
    {data?.candidates.map(p=><article className="cover-candidate" key={p.code}>
      <strong>{p.name}</strong><small>{p.territory} · {p.km!==null?p.km+' km away':'Distance unavailable'}</small>
      {p.km!==null&&p.captured&&<small>Shared {stamp(p.captured)} IST · ±{Math.round(p.accuracy||0)} m</small>}
      <small>{p.load} planned stops on this date · Daily target {data.target}</small>
      <div className="cover-row-actions">
        <button aria-expanded={expanded===p.code} onClick={()=>expand(expanded===p.code?'':p.code)}>View week beat</button>
        <button disabled={busy} onClick={()=>select(p.code)}>Choose BDM</button>
      </div>
      {expanded===p.code&&<div className="cover-week">
        {!p.has_plan&&<p>No saved beat this week.</p>}
        <table className="report-table"><thead><tr><th>Day</th><th>Stops</th></tr></thead>
          <tbody>{p.week.map(d=><tr key={d.day} className={d.day===request.day?'cover-request-day':''}>
            <th scope="row">{dateLabel(d.day)}</th><td>{d.stops.length?d.stops.map(s=><small key={s.code}>
              {s.name} · {s.territory}{s.cover&&' · Temporary cover'}</small>):'No stops'}</td>
          </tr>)}</tbody></table>
      </div>}
    </article>)}
    {data&&!data.candidates.length&&<p>No covering BDMs available.</p>}
  </aside>
}
