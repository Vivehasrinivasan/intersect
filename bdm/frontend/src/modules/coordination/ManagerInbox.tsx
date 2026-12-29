import { useState, useEffect } from 'react'
import { ChevronRight, MessagesSquare } from 'lucide-react'
import { type Pack, type Shop, type Thread, visits } from '../../shared/models'
import type { Field } from '../../shared/sync'
import { Sheet } from '../../shared/Sheet'

export function active(t: Thread) {
  return !['Confirmed', 'Cancelled'].includes(t.state) &&
    (t.state !== 'Resolved' || t.messages.at(-1)?.actor === 'Manager')
}

export function ManagerInbox({pack, field, open}: {pack: Pack; field: Field; open: (s:Shop)=>void}) {
  const [key, select] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [revision,setRevision] = useState(0)
  useEffect(()=>{
    let current=true
    if(key) void field.recoverNote(key).then(value=>{if(current && value)setNote(value)})
    return ()=>{current=false}
  },[key])
  const rows = [...(pack.threads || [])].sort((a,b) => Number(active(b))-Number(active(a)) ||
    b.messages.at(-1)!.at.localeCompare(a.messages.at(-1)!.at))
  const find = (item: Thread) => pack.shops.find(s=>s.code === item.code)
  const t = rows.find(item=>item.thread === key)
  const shop = t && find(t)
  const source = t && visits(pack).find(e=>e.id === t.visit)
  const pending = pack.events.some(e=>e.data.kind === 'reply' && e.data.thread === key)
  if (!rows.length) return null
  return <section className="card directory managerInbox">
    <h3><MessagesSquare/>Manager inbox</h3>
    {rows.map(item=><button className="call" key={item.thread} onClick={()=>{select(item.thread);setError('');setNote('');setRevision(item.revision)}}>
      <span className="grow">
        <strong>{find(item)?.name || item.code} · {item.category}</strong>
        <small>{item.messages.at(-1)?.note} {item.due && ' · '+item.due}</small>
      </span>
      <span className="badge lilac">{item.state}</span><ChevronRight/>
    </button>)}
    {t && <Sheet title={shop?.name || t.code} subtitle={t.category+' · '+t.state} close={()=>select('')}>
      <div className="fields">
        {source && <p>{source.data.outcome} · {source.data.action || source.data.review}</p>}
        {t.due && <strong>Due {t.due}</strong>}
        {t.messages.map((m,i)=><div key={i} className="box">
          <strong>{m.actor} · {m.change}</strong><p>{m.note}</p>
          <small>{new Date(m.at).toLocaleString('en-IN')}</small>
        </div>)}
        {t.rep !== pack.rep.code ? <p>Cover assigned to {t.rep}.</p> :
         pending ? <p>Reply saved on device. Check Sync status.</p> :
         <form className="fields" key={key} onSubmit={async e=>{
           e.preventDefault()
           const data = new FormData(e.currentTarget)
           const note = String(data.get('note')).trim()
           if(!note) return setError('Add a note first.')
           try {
             await field.submit({kind:'reply', thread:key, revision:Number(data.get('revision')),
               change:String(data.get('change')), note})
             select('')
           } catch {setError('Unable to save this reply on your device.')}
         }}>
           <input type="hidden" name="revision" value={revision} />
           <select name="change" aria-label="Response">
             {t.state === 'Resolved' && t.messages.findLast(m=>['Resolve','Accept exception','Accept order','Reconcile'].includes(m.change))?.actor === 'Manager' && <option>Confirm</option>}
             {['Confirmed','Resolved','Cancelled'].includes(t.state) ? t.category!=='Cover'&&<option>Reopen</option> : <>
               <option>Acknowledge</option><option>Start</option><option>Correct</option>
               {(['Task','Master','Cover'].includes(t.category)||t.category==='Promise'&&source?.data.assignee==='BDM') && <option>Resolve</option>}
             </>}
             <option>Reply</option>{(t.category!=='Cover'||!['Confirmed','Resolved','Cancelled'].includes(t.state))&&<option>Dispute</option>}
           </select>
           <textarea required name="note" maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder="Add a reply or correction" />
           {error && <p role="alert">{error}</p>}
           {revision!==t.revision?<button type="button" onClick={()=>setRevision(t.revision)}>I’ve read the latest update</button>:
           <button className="primary">Send response</button>}
         </form>}
        {shop && <button onClick={()=>{select('');open(shop)}}>Open outlet</button>}
      </div>
    </Sheet>}
  </section>
}
