import {useState} from 'react'
import {ChevronRight, Search, Store} from 'lucide-react'
import {closed, money, stamp, type Overview, type Row} from '../shared'

function description({thread:t,visit:v,shop:s,detail}:Row) {
  if(detail)return detail
  if(t?.messages.length)return t.messages.at(-1)!.note
  if(t?.category==='Review')return v?.flags.join(' · ')
  if(t?.category==='Collection')return v?.data.payment+' · '+money(v!.data.amount)
  if(t?.category==='Order')return v?.data.quantity+' × '+v?.data.order
  return v?.data.action||s.reason
}
export function Worklist({rows,d,open,query,setQuery,title}:{
  rows:Row[];d:Overview;open:(row:Row)=>void;query:string;setQuery:(v:string)=>void;title:string
}){
  const [limit,more]=useState(30)
  const reps=new Map(d.reps.map(r=>[r.code,r]))
  const results=rows.filter(r=>[r.shop.name,r.thread?.category,r.thread?.state,r.label,
    description(r),r.visit?.data.blocker,r.visit?.data.review,reps.get(r.shop.rep)?.name,reps.get(r.shop.rep)?.territory,
    r.thread&&reps.get(r.thread.rep)?.name,r.thread&&reps.get(r.thread.rep)?.territory]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="card work">
    <div className="spread"><h2>{title} <em>{results.length}</em></h2>
      <label className="search"><Search size={16}/><input type="search" aria-label="Search work"
        placeholder="Search outlet, BDM or issue" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    {!!results.length&&<div className="line labels" aria-hidden="true"><span>Outlet</span><span>Territory / BDM</span><span>Reason</span><span>Status</span></div>}
    {results.slice(0,limit).map(r=>{
      const {shop:s,thread:t,visit:v}=r
      const rep=reps.get(s.rep), visitor=reps.get(v?.rep||r.cover?.rep||t?.rep||s.rep)
      const overdue=t?.due && !closed(t) && t.due<d.today
      const when=t?.messages.at(-1)?.at||v?.at
      return <button className="line item" key={t?.thread??(v?v.rep+':'+v.id:s.code)} onClick={()=>open(r)}>
        <span className="outlet"><i><Store size={18}/></i><span><strong>{s.name}</strong><small>{s.type||'Unclassified'}</small></span></span>
        <span className="item-person">{rep?.territory}<small>{visitor?.name}{(r.cover||v?.cover)&&' · Temporary cover'}</small></span>
        <span className="item-reason"><strong>{t?.category||r.label||s.reason}</strong><small>{description(r)}</small></span>
        <span className="item-status">{t||v||r.cover?<><b className={overdue||t?.state==='Disputed'?'warn pill':'pill'}>{overdue?'Overdue':t?.state||v?.evidence.status||r.cover?.state}</b>
          <small>{t?.due?'Due '+t.due:when?stamp(when):''}</small></>:<b className="action">{s.eligible?'Assign':'Review'}</b>}</span>
        <ChevronRight size={16}/>
      </button>
    })}
    {!results.length&&<p className="empty">{title==='Evidence'&&!query
      ?'No evidence reviews need your decision under these filters. Open any physical submission in Visits to check its GPS evidence.'
      :'No matching outlets. Try another filter or date.'}</p>}
    {results.length>limit&&<button className="more" onClick={()=>more(limit+30)}>Show more</button>}
  </section>
}
