import {ClipboardList, ChevronRight} from 'lucide-react'
import {month, stamp, type Overview, type Row} from '../shared'

export function SurveyDesk({rows,archived,overview,query,search,open}:{
  rows:Row[];archived:Row[];overview:Overview;query:string;search:(value:string)=>void;open:(row:Row)=>void
}) {
  const people=new Map(overview.reps.map(rep=>[rep.code,rep]))
  const groups=new Map<string,Row[]>()
  for(const row of rows){
    const group=groups.get(row.shop.code) || []
    group.push(row)
    groups.set(row.shop.code,group)
  }
  const term=query.trim().toLowerCase()
  const matches=({shop,visit}:Row)=>[shop.name,people.get(shop.rep)?.territory,visit&&people.get(visit.rep)?.name]
    .some(value=>value?.toLowerCase().includes(term))
  const visible=[...groups.values()].filter(group=>!term||group.some(matches)).sort((a,b)=>
    Number(b.some(row=>row.visit?.survey_match))-Number(a.some(row=>row.visit?.survey_match)) ||
    a[0].shop.name.localeCompare(b[0].shop.name))
  const saved=archived.filter(row=>!term||matches(row))
  function cards(group:Row[]){
    return <div className="survey-cards">{group.map(row=>{
      const visit=row.visit!
      const person=people.get(visit.rep)
      return <article className="survey-card" key={visit.rep+':'+visit.id}>
        <div><strong>{stamp(visit.data.started)} IST</strong>
          <small>{person?.name||'Former BDM'}{person?.territory&&' · '+person.territory}{visit.cover&&' · Temporary cover'}</small>
        </div>
        {visit.survey_match&&<span className="survey-alert">Matching same-day answers</span>}
        <p>{visit.data.review}</p>
        {visit.data.blocker&&<small>Blocker · {visit.data.blocker}</small>}
        <button type="button" className="detail-action" onClick={()=>open({...row,openSurvey:true})}>
          {visit.survey_archived?'View and restore':'Open survey'} <ChevronRight size={16}/>
        </button>
      </article>
    })}</div>
  }
  return <section className="card work survey-desk">
    <div className="spread"><div><h2>Survey duplicates <em>{visible.length}</em></h2>
      <p>{month(overview.today.slice(0,7))} · Compare repeat submissions by outlet.</p></div>
      <input aria-label="Find surveys" type="search" placeholder="Search outlet, territory or BDM" value={query} onChange={e=>search(e.target.value)}/>
    </div>
    <div className="survey-desk-body">
      {!visible.length&&<p className="empty">No repeat surveys match this view.</p>}
      {visible.map(group=>{
        const {shop}=group[0]
        return <details className="survey-group" open={visible.length===1||undefined} key={shop.code}>
          <summary><ClipboardList size={19}/><span><strong>{shop.name}</strong><small>{people.get(shop.rep)?.territory} · {shop.type}</small></span>
            <b>{group.length} surveys</b></summary>
          {cards(group)}
        </details>
      })}
      <details className="survey-group">
        <summary><span><strong>Archived surveys</strong><small>Open a survey to restore it.</small></span><b>{saved.length}</b></summary>
        {saved.length?saved.map(row=><div className="survey-archive-item" key={row.visit!.rep+':'+row.visit!.id}>
          <strong>{row.shop.name} · {people.get(row.shop.rep)?.territory}</strong>{cards([row])}
        </div>):<p className="empty">No archived surveys match this view.</p>}
      </details>
    </div>
  </section>
}
