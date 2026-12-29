import { dateLabel, issues, money, month, type Overview, type Shop, type Thread, type Visit } from '../shared'

export function OutletProfile({shop, overview, threads, effective, openVisit, openThread}: {
  shop:Shop;overview:Overview;threads:Thread[];effective?:string;openVisit:(visit:Visit)=>void;openThread:(key:string)=>void
}) {
  const team = new Map(overview.reps.map(rep=>[rep.code,rep]))
  const submitted = overview.visits.filter(visit=>visit.data.code===shop.code)
  const cover = threads.filter(thread=>['Cover','Cover request'].includes(thread.category))
  const person = (code:string) => {
    const rep=team.get(code)
    return rep ? `${rep.name} · ${rep.territory}` : 'Former BDM'
  }
  return <section className="visit-report" aria-label="Outlet profile">
    <div className="report-heading">
      <h3>Outlet profile</h3>
      <strong>{person(effective||shop.rep)} · {effective?'Temporary cover':'Primary assignment'}</strong>
      {effective&&<small>Primary BDM {person(shop.rep)}</small>}
      <p>{shop.reason} · Territory score {shop.score.toFixed(1)}/100 · {shop.reports} historical logs</p>
      {!!shop.gap&&<p>{money(shop.gap)} below 3-month average</p>}
      {issues(shop)&&<p>{issues(shop)}</p>}
    </div>
    <section className="report-section">
      <h4>Last six months of billing</h4>
      <table className="billing-table"><thead><tr><th scope="col">Month</th><th scope="col">Units</th><th scope="col">Billed</th></tr></thead>
        <tbody>{shop.billing?.map(row=><tr key={row.month}><th scope="row">{month(row.month)}</th>
          <td>{row.units??'—'}</td><td>{row.value==null?'No invoice row':money(row.value)}</td></tr>)}</tbody></table>
    </section>
    <section className="report-section">
      <h4>Temporary cover</h4>
      {cover.length ? cover.map(thread=>{
        const label=(thread.category==='Cover'?'Assigned to ':'Requested by ')+person(thread.rep)+' · '+thread.state+
          (thread.due?' · '+dateLabel(thread.due):'')
        return thread.category==='Cover'&&thread.visit?<p key={thread.thread}>{label}</p>:
          <button className="report-link" type="button" key={thread.thread} onClick={()=>openThread(thread.thread)}>{label}</button>
      }) : <p>No cover requests or assignments.</p>}
    </section>
    <section className="report-section">
      <h4>Submitted visits</h4>
      {submitted.length ? submitted.map(visit=><button className="report-link" type="button" key={`${visit.rep}:${visit.id}`} onClick={()=>openVisit(visit)}>
        {dateLabel(visit.day)} · {person(visit.rep)} · {visit.data.outcome}{visit.cover&&' · Temporary cover'}
      </button>) : <p>No new field submissions.</p>}
    </section>
  </section>
}
