import {chat, dateLabel, month, physical, stamp, survey, type Overview, type Row} from '../shared'

export function MonthlySummary({overview,period,setPeriod,area,rep,type,open,openDuplicates}: {
  overview:Overview;period:string;setPeriod:(month:string)=>void;area:string;rep:string;type:string;open:(row:Row)=>void;openDuplicates:()=>void
}) {
  const shops=new Map(overview.shops.map(shop=>[shop.code,shop]))
  const team=new Map(overview.reps.map(person=>[person.code,person]))
  const rows=overview.visits.flatMap(visit=>{
    const shop=shops.get(visit.data.code), person=team.get(visit.rep)
    const territory=shop?team.get(shop.rep)?.territory:undefined
    if(!shop||!visit.day.startsWith(period)||!physical(visit)||rep&&visit.rep!==rep||
      type&&shop.type!==type||area&&area!==territory&&area!==person?.territory)return []
    return [{shop,visit,person,territory}]
  }).sort((a,b)=>Date.parse(b.visit.data.started)-Date.parse(a.visit.data.started))
  const covered=new Set(rows.filter(({visit})=>chat(visit)&&visit.supported).map(({shop})=>shop.code))
  const surveys=rows.filter(({visit})=>survey(visit)&&!visit.survey_archived).length
  const repeats=new Set(rows.filter(({visit})=>visit.survey_repeat).map(({shop})=>shop.code)).size
  const covers=rows.filter(({visit})=>visit.cover).length
  const coverVisits=new Map<string,typeof overview.visits[number]>()
  for(const visit of overview.visits)if(visit.cover&&chat(visit)&&visit.day.startsWith(period)){
    coverVisits.set(visit.day+':'+visit.data.code,visit)
  }
  const coverAssignments=overview.threads.filter(t=>t.category==='Cover'&&t.state!=='Cancelled'&&t.due.startsWith(period))
    .flatMap(t=>{
      const shop=shops.get(t.code)
      const completed=coverVisits.get(t.due+':'+t.code)
      const person=team.get(completed?.rep||t.rep)
      const territory=team.get(t.owner)?.territory
      if(!shop||rep&&rep!==person?.code||type&&shop.type!==type||area&&area!==territory&&area!==person?.territory)return []
      return [{thread:t,shop,person,territory,completed}]
    }).sort((a,b)=>b.thread.due.localeCompare(a.thread.due)||a.shop.name.localeCompare(b.shop.name))
  return <section className="card work monthly-report">
    <div className="spread"><h2>{month(period)} field summary</h2>
      <label>Report month<input type="month" value={period} max={overview.today.slice(0,7)} onChange={e=>{if(e.target.value)setPeriod(e.target.value)}}/></label>
    </div>
    <div className="monthly-totals" aria-label="Monthly totals">
      <div><strong>{covered.size}</strong><span>Distinct outlets covered</span></div>
      <div><strong>{rows.length}</strong><span>On-site submissions</span></div>
      <div><strong>{surveys}</strong><span>Conversation reports</span></div>
      <div><strong>{covers}</strong><span>Temporary cover visits</span></div>
    </div>
    <p>Coverage counts each outlet once after a supported or manager-accepted conversation. The table keeps each submission separate.</p>
    {!!repeats&&<button className="detail-action" onClick={openDuplicates}>
      Review {repeats} {repeats===1?'outlet':'outlets'} with repeat surveys this month
    </button>}
    {!!covered.size&&<details className="monthly-covered"><summary>View covered outlets</summary>
      {[...covered].map(code=>rows.find(r=>r.shop.code===code&&chat(r.visit)&&r.visit.supported)!)
        .sort((a,b)=>a.shop.name.localeCompare(b.shop.name)).map(({shop,visit,person,territory})=><p key={shop.code}>
          <button onClick={()=>open({shop,visit})}>{shop.name} · {territory||'Territory unavailable'}
            {visit.cover&&` · ${person?.name||'Covering BDM'} (cover)`}</button>
        </p>)}
    </details>}
    <h3 className="monthly-cover-heading">Visit reports</h3>
    {rows.length>0&&<div className="report-table-wrap mobile-report" tabIndex={0} role="region" aria-label="Monthly visit reports"><table className="report-table" role="table">
      <thead role="rowgroup"><tr role="row"><th scope="col">Visit date</th><th scope="col">Outlet</th><th scope="col">Visiting BDM</th><th scope="col">Report</th><th scope="col">Outcome</th></tr></thead>
      <tbody role="rowgroup">{rows.map(({visit,shop,person,territory})=><tr role="row" key={`${visit.rep}:${visit.id}`}>
        <td role="cell" data-label="Visit date">{dateLabel(visit.day)}<small>{stamp(visit.data.started).split(', ').at(-1)} IST</small></td>
        <td role="cell" className="mobile-cell-outlet"><strong>{shop.name}</strong><small>{territory}</small></td>
        <td role="cell" data-label="Visiting BDM">{person?.name||'Former BDM'}
          <small>{[person?.territory,visit.cover?'Temporary cover':null].filter(Boolean).join(' · ')}</small></td>
        <td role="cell" className="mobile-cell-report"><button onClick={()=>open({shop,visit})}>{visit.survey_archived?'View archived survey':survey(visit)?'Read survey':'Read visit'}</button>
          {visit.survey_repeat&&<small className="survey-alert">{visit.survey_match?'Matching same-day answers':'Repeat survey this month'}</small>}
          {!visit.survey_archived&&visit.data.review&&<small className="report-excerpt">{visit.data.review}</small>}</td>
        <td role="cell" data-label="Outcome">{visit.data.outcome}<small>{visit.accepted?'Manager accepted':visit.evidence.status}</small></td>
      </tr>)}</tbody>
    </table></div>}
    {!rows.length&&<p className="empty">No on-site submissions match this month and filters.</p>}
    <h3 className="monthly-cover-heading">Temporary cover assignments</h3>
    {coverAssignments.length?<div className="report-table-wrap mobile-report" tabIndex={0} role="region" aria-label="Monthly cover assignments"><table className="report-table" role="table">
      <thead role="rowgroup"><tr role="row"><th scope="col">Cover date</th><th scope="col">Outlet</th><th scope="col">Covering BDM</th><th scope="col">Status</th></tr></thead>
      <tbody role="rowgroup">{coverAssignments.map(({thread,shop,person,territory,completed})=><tr role="row" key={thread.thread}>
        <td role="cell" data-label="Cover date">{dateLabel(thread.due)}</td>
        <td role="cell" className="mobile-cell-outlet"><button onClick={()=>open({shop,cover:thread,visit:completed})}>{shop.name}</button><small>{territory}</small></td>
        <td role="cell" data-label="Covering BDM">{person?.name||'Former BDM'}<small>{person?.territory}</small></td>
        <td role="cell" data-label="Status">{completed?'Completed':thread.due<overview.today?'No conversation recorded':'Assigned'}</td>
      </tr>)}</tbody>
    </table></div>:<p className="empty">No temporary cover assignments match this month and filters.</p>}
  </section>
}
