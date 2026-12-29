import { useState, useEffect } from 'react'
import { ChevronRight, MessagesSquare } from 'lucide-react'
import { type Pack, type Shop, type Thread, visits } from '../../shared/models'
import type { Field } from '../../shared/sync'
import { Sheet } from '../../shared/Sheet'

export function active(t: Thread, rep: string) {
  return t.rep === rep && t.action_for === 'BDM' && !['Cover','Cover request'].includes(t.category)
}

export function ManagerInbox({pack, field, open}: {pack: Pack; field: Field; open: (s:Shop)=>void}) {
  const [key, select] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [revision,setRevision] = useState(0)
  const [response, setResponse] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(()=>{
    let current=true
    if(key) void field.recoverNote(key).then(value=>{if(current && value)setNote(value)})
    return ()=>{current=false}
  },[key])
  const isTask = (item:Thread) => active(item, pack.rep.code)
  const rows = (pack.threads || []).filter(t=>!['Cover','Cover request'].includes(t.category)).sort((a,b) => Number(isTask(b))-Number(isTask(a)) ||
    (b.messages.at(-1)?.at || '').localeCompare(a.messages.at(-1)?.at || ''))
  const find = (item: Thread) => pack.shops.find(s=>s.code === item.code)
  const t = rows.find(item=>item.thread === key)
  const shop = t && find(t)
  const source = t && visits(pack).find(e=>e.id === t.visit)
  const pending = pack.events.some(e=>e.data.kind === 'reply' && e.data.thread === key)
  if (!rows.length) return null
  return <section className="card directory managerInbox">
    <h3><MessagesSquare/>Manager inbox</h3>
    {rows.map(item=><button className="call" key={item.thread} onClick={()=>{select(item.thread);setError('');setNote('');setRevision(item.revision);setResponse('')}}>
      <span className="grow">
        <strong>{find(item)?.name || item.outlet_name || 'Outlet name unavailable'} · {item.category}</strong>
        <small>{item.messages.at(-1)?.note} {item.due && ' · '+item.due}</small>
      </span>
      {isTask(item)?<span className="badge lilac">{item.state}</span>:<small>{item.state}</small>}<ChevronRight/>
    </button>)}
    {t && <Sheet title={shop?.name || t.outlet_name || 'Outlet name unavailable'} subtitle={t.category+' · '+t.state} close={()=>select('')}>
      <div className="fields">
        {source && <p>{source.data.outcome} · {source.data.action || source.data.review}</p>}
        {t.due && <strong>Due {t.due}</strong>}
        {t.category==='Cover'&&t.outlet_territory&&<p>Outlet territory · {t.outlet_territory}</p>}
        {t.category==='Cover'&&isTask(t)&&!shop&&t.due>pack.today&&<p>Outlet details become available after syncing on the cover date.</p>}
        {t.messages.map((m,i)=><div key={i} className="box">
          <strong>{m.actor_name || (m.actor==='Manager'?'Manager':'BDM')} · {m.change}</strong><p>{m.note}</p>
          <small>{new Date(m.at).toLocaleString('en-IN')}</small>
        </div>)}
        {shop && isTask(t) && <button onClick={()=>{select('');open(shop)}}>Open outlet</button>}
        {t.rep !== pack.rep.code ? <p>Cover assigned to {t.rep_name||'the covering BDM'}{t.rep_territory&&` · ${t.rep_territory}`}.</p> :
         pending ? <p>Reply saved on device. Check Sync status.</p> :
         <details open={isTask(t) || undefined}>
         <summary>{isTask(t)?'Respond to task':'Respond to update'}</summary>
         <form className="fields" key={key} onSubmit={async e=>{
           e.preventDefault()
           if (busy || revision!==t.revision || !response) return
           const text = note.trim() || (response==='Acknowledge'?'Acknowledged.':response==='Confirm'?'Confirmed.':'')
           if(!text) return setError('Add a note first.')
           setBusy(true)
           try {
             await field.submit({kind:'reply', thread:key, revision, change:response, note:text})
             select('')
           } catch {setError('Unable to save this reply on your device.')}
           finally {setBusy(false)}
         }}>
           <select required value={response} onChange={e=>{setResponse(e.target.value);setError('')}} aria-label="Response">
             <option value="">Choose a response</option>
             {t.state === 'Resolved' && t.messages.findLast(m=>['Resolve','Accept exception','Accept order','Reconcile'].includes(m.change))?.actor === 'Manager' && <option>Confirm</option>}
             {['Confirmed','Resolved','Cancelled'].includes(t.state) ? !['Cover','Cover request'].includes(t.category)&&<option>Reopen</option> : <>
               {isTask(t)&&<>
                 {['Requested','Reopened','Returned','Disputed'].includes(t.state)&&<option>Acknowledge</option>}
                 {['Task','Master','Cover','Promise'].includes(t.category)&&t.state!=='In progress'&&<option>Start</option>}
                 {['Returned','Disputed'].includes(t.state)&&<option>Correct</option>}
                 {(['Task','Master','Cover'].includes(t.category)||t.category==='Promise'&&source?.data.assignee==='BDM') && <option>Resolve</option>}
               </>}
             </>}
             <option>Reply</option>{t.category!=='Cover request'&&(t.category!=='Cover'||!['Confirmed','Resolved','Cancelled'].includes(t.state))&&<option>Dispute</option>}
           </select>
           <textarea name="note" required={!!response&&!['Acknowledge','Confirm'].includes(response)} maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder="Add a reply or correction" />
           {error && <p role="alert">{error}</p>}
           {revision!==t.revision?<button type="button" onClick={()=>{setRevision(t.revision);setResponse('')}}>I’ve read the latest update</button>:
           <button className="primary" disabled={busy||!response}>Send response</button>}
         </form></details>}
        {!isTask(t)&&<button onClick={()=>select('')}>Done</button>}
      </div>
    </Sheet>}
  </section>
}
