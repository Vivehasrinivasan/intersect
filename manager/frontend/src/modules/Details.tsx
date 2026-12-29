import {useEffect, useRef, useState, type FormEvent} from 'react'
import {ArrowRight, X} from 'lucide-react'
import {api, closed, issues, money, month, stamp, type Overview, type Row, type Thread, type Visit} from '../shared'

function options(t:Thread,v?:Visit) {
  const resolver=t.messages.findLast(m=>['Resolve','Accept exception','Accept order','Reconcile'].includes(m.change))
  if(closed(t))return [...(t.state==='Resolved'&&resolver?.actor!=='Manager'?['Confirm']:[]),'Reopen','Reply']
  const choices=['Reply','Acknowledge','Start','Return','Unresolved','Dispute','Cancel']
  if(t.category==='Review')return ['Return','Accept exception','Request correction',...choices.filter(c=>c!=='Return')]
  if(t.category==='Collection')return v?.data.payment==='Promised'?choices:['Reconcile',...choices]
  if(t.category==='Order')return ['Accept order',...choices]
  return [...choices,'Resolve']
}

function Evidence({v,d}:{v:Visit;d:Overview}){
  const x=v.data, e=v.evidence
  const rep=d.reps.find(r=>r.code===v.rep)
  return <section className="evidence">
    <h3>{x.outcome} · {rep?.name||v.rep}</h3>
    <p>{stamp(x.started)} to {stamp(x.finished)} · Received {stamp(v.at)}</p>
    <p>{v.day===d.day && (rep?.planned.includes(x.code)?'Planned · ':'Unplanned · ')}{e.status}
      {v.accepted?' · Manager accepted':''}</p>
    {!!v.flags.length&&<p className="warn">{v.flags.join(' · ')}</p>}
    {e.card&&<p>Card {e.card} · GPS {e.proximity} {e.metres!=null&&Math.round(e.metres)+' m'}
      {v.accuracy!=null&&' ± '+Math.round(v.accuracy)+' m'}</p>}
    {x.exception&&<p>{x.exception}</p>}
    {x.review&&<p>{x.review} · Blocker · {x.blocker}</p>}
    {x.action&&<p>{x.assignee} · {x.action} by {x.due}</p>}
    {x.quantity>0?<p>{x.quantity} × {x.order} requested</p>:x.no_order&&<p>No order · {x.no_order}</p>}
    {x.payment!=='None'&&<p>{x.payment} · {money(x.amount)} {x.reference}</p>}
    <p>Retailer recap as reported by BDM · {x.recap}</p>
  </section>
}

export function Details({row,d,close,refresh}:{
  row:Row;d:Overview;close:()=>void;refresh:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const {shop:s}=row
  const rep=d.reps.find(r=>r.code===s.rep)!
  const [thread,choose]=useState(row.thread?.thread||'')
  const t=d.threads.find(item=>item.thread===thread)
  const visit=t?d.visits.find(v=>v.id===t.visit&&v.rep===t.rep):row.visit
  const related=d.threads.filter(x=>x.code===s.code)
  const [kind,setKind]=useState('Task')
  const [busy,saving]=useState(false)
  const [error,setError]=useState('')
  const retry=useRef({signature:'',id:''})
  useEffect(()=>{dialog.current?.showModal()},[])
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const due=String(data.get('due')||'')
    const note=String(data.get('note')||'').trim()
    if(!note)return setError('Add a decision or instructions.')
    const body={code:s.code,category:t?.category||kind,revision:t?.revision||0,visit:t?.visit||'',
      rep:t?.rep||(kind==='Cover'?String(data.get('rep')):s.rep),
      change:t?String(data.get('change')):'Assign',due:due||null,note}
    const signature=JSON.stringify([thread,body])
    if(retry.current.signature!==signature)retry.current={signature,id:crypto.randomUUID()}
    const id=retry.current.id
    saving(true);setError('')
    try{
      await api('actions',{...body,id,thread:t?.thread||(kind==='Cover'?'cover:'+s.code+':'+due:id)})
      refresh()
    }catch(err){setError((err as Error).message);saving(false)}
  }
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onClick={e=>{if(!busy&&e.target===dialog.current)close()}}>
    <div className="drawer">
      <div className="spread"><span>{rep.territory} · {s.code}</span>
        <button aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button></div>
      <h2>{s.name}</h2><p>{rep.name} · {s.type} · {s.status||'Status unknown'}</p>
      <section className="facts">
        <strong>{month(s.period)} · {money(s.current)} billed</strong>
        <p>{s.reason} · Territory score {s.score.toFixed(1)}/100 · {s.reports} historical logs</p>
        {!!s.gap&&<p>{money(s.gap)} below 3-month average</p>}
        {issues(s)&&<p>{issues(s)}</p>}
      </section>
      {!!related.length&&<label>Outlet history
        <select value={thread} onChange={e=>{choose(e.target.value);setError('')}}>
          <option value="">New assignment</option>
          {related.map(item=><option key={item.thread} value={item.thread}>
            {item.category} · {item.state} · {item.due||item.visit.slice(0,8)||item.thread.slice(0,8)}
          </option>)}
        </select>
      </label>}
      {visit&&<Evidence v={visit} d={d}/>}
      {t&&<>
        <h3>{t.category} · {t.state} {t.due&&' · Due '+t.due}</h3>
        {t.resolution&&<p>BDM resolution · {t.resolution}</p>}
        {t.messages.map((message,i)=><article key={i}>
          <small>{message.actor} · {stamp(message.at)} · {message.change}</small><p>{message.note}</p>
        </article>)}
      </>}
      <form key={thread} onSubmit={save}>
        {t?<label>Decision
          <select name="change">{options(t,visit).map(c=><option key={c}>{c}</option>)}</select>
        </label>:<>
          <label>Assign work<select value={kind} onChange={e=>setKind(e.target.value)}>
            <option value="Task">Follow-up · {rep.name}</option>
            <option value="Master">Master correction · {rep.name}</option>
            {s.eligible&&<option value="Cover">Temporary cover</option>}
          </select></label>
          {kind==='Cover'&&<label>Covering BDM
            <select name="rep" required defaultValue=""><option disabled value="">Choose a BDM</option>
              {d.reps.filter(r=>r.code!==s.rep).map(r=><option key={r.code} value={r.code}>
                {r.name} · {r.territory} · {r.hasPlan?r.planned.length+' stops on '+d.day:'Plan unknown'}
              </option>)}</select>
            <small>Confirm travel and availability. Both BDMs receive this date.</small>
          </label>}
        </>}
        {t?.category!=='Cover'&&! (t&&closed(t))&&<label>
          {t?'Change deadline (optional)':kind==='Cover'?'Cover date':'Due date'}
          <input name="due" required={!t} type="date" min={d.today} defaultValue={t?'':d.day<d.today?d.today:d.day}/>
        </label>}
        <label>Message to BDM<textarea name="note" required maxLength={500} rows={3}
          placeholder="Give the reason, next step or supporting reference"/></label>
        {error&&<p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy?'Saving…':t?'Send decision':'Assign work'} <ArrowRight size={17}/></button>
      </form>
    </div>
  </dialog>
}
