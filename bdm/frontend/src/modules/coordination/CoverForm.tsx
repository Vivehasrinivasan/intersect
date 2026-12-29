import { useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { sendCoverRequest } from '../../shared/sync'
import type { Pack } from '../../shared/models'

export function CoverForm({pack,done}:{pack:Pack;done:()=>void}) {
  const [day,setDay]=useState(pack.today)
  const [reason,setReason]=useState('')
  const [query,setQuery]=useState('')
  const [picked,pick]=useState<string[]>([])
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const retry=useRef({signature:'',id:''})
  const owned=pack.shops.filter(s=>!s.cover&&s.eligible)
  const matches=owned.filter(s=>[s.name,s.type,s.territory,s.owner].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Number(picked.includes(b.code))-Number(picked.includes(a.code))||a.name.localeCompare(b.name))
  return <form className="cover-form" onSubmit={async event=>{
    event.preventDefault()
    if(busy||!picked.length||!reason.trim())return
    const payload={day,reason:reason.trim(),outlets:picked}
    const signature=JSON.stringify(payload)
    if(retry.current.signature!==signature)retry.current={signature,id:crypto.randomUUID()}
    wait(true);fail('')
    try{await sendCoverRequest({...payload,id:retry.current.id});done()}
    catch(e){fail(e instanceof TypeError?'Reconnect and try again. Your selections are still here.':(e as Error).message)}
    finally{wait(false)}
  }}>
    <div className="cover-form-date"><label htmlFor="cover-day">Cover date</label>
      <input id="cover-day" type="date" min={pack.today} required value={day} onChange={e=>setDay(e.target.value)}/></div>
    <fieldset>
      <legend>Choose outlets <span>{picked.length} selected</span></legend>
      <label className="cover-search"><Search size={17}/><input type="search" value={query}
        onChange={e=>setQuery(e.target.value)} aria-label="Find outlets to cover" placeholder="Search by outlet or owner"/></label>
      <div className="cover-options">
        {matches.map(s=><label key={s.code} className="cover-option">
          <input type="checkbox" checked={picked.includes(s.code)} disabled={!picked.includes(s.code)&&picked.length>=100}
            onChange={e=>pick(e.target.checked?[...picked,s.code]:picked.filter(code=>code!==s.code))}/>
          <span><strong>{s.name}</strong><small>{[s.type,s.territory,s.owner].filter(Boolean).join(' · ')}</small></span>
        </label>)}
        {!matches.length&&<p className="cover-note">No eligible outlets match this search.</p>}
      </div>
    </fieldset>
    <label className="cover-reason">Reason for cover
      <textarea value={reason} onChange={e=>setReason(e.target.value)} required maxLength={500} rows={3}/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="cover-form-footer"><button className="primary" disabled={busy||!picked.length||!reason.trim()}>
      {busy?'Sending…':'Send cover request'}</button></div>
  </form>
}
