import { useState } from 'react'
import { displayDate, localDay, money, visits, type OutletReportEntry, type Pack, type Shop } from '../../shared/models'
import { billingMonths, BillingTable } from './BillingTable'
import { SurveyPermission } from '../visits/SurveyPermission'
import type { Field } from '../../shared/sync'

export function OutletReport({shop, pack, back, fromVisit, field, openConversation}: {
  shop:Shop;pack:Pack;back:()=>void;fromVisit:boolean;field:Field;openConversation:(key:string)=>void
}) {
  const months=billingMonths(pack.today.slice(0,7)).reverse()
  const [selected,setSelected]=useState(months[0])
  const records=new Map<string,OutletReportEntry>()
  for(const report of pack.reports || []) if(report.data.code===shop.code) records.set(`${report.rep}:${report.id}`,report)
  for(const entry of visits(pack)) {
    if(entry.data.code!==shop.code||['Call','Skipped','Cover request'].includes(entry.data.outcome)) continue
    const key=`${pack.rep.code}:${entry.id}`
    if(entry.survey_archived){records.delete(key);continue}
    const existing=records.get(key)
    records.set(key,{id:entry.id,rep:pack.rep.code,visitor:pack.rep.name,territory:pack.rep.territory,
      status:entry.result.status,cover:existing?.cover??!!shop.cover,data:entry.data})
  }
  const rows=[...records.values()].filter(r=>localDay(r.data.started).startsWith(selected))
    .sort((a,b)=>Date.parse(b.data.started)-Date.parse(a.data.started))
  const historical=shop.history.filter(log=>localDay(log.day).startsWith(selected))
  const surveys=rows.filter(row=>['Owner','Staff'].includes(row.data.outcome)&&row.status!=='Auto-cancelled')
  return <div className="fields outlet-report">
    <div className="report-controls">
      <button onClick={back}>{fromVisit?'Back to visit':'Back to outlet'}</button>
      <label>Report month<select value={selected} onChange={e=>setSelected(e.target.value)}>
        {months.map(month=><option key={month} value={month}>{displayDate(`${month}-01`,{month:'long',year:'numeric'})}</option>)}
      </select></label>
    </div>
    <details className="box"><summary>Last six months of billing</summary><BillingTable shop={shop}/></details>
    <h3>Visit reports · {rows.length}</h3>
    {selected===pack.today.slice(0,7)&&surveys.length>1&&<p className="conversation-context">
      {surveys.length} surveys were submitted for this outlet this month.
    </p>}
    {!rows.length&&<p>No on-site visits recorded for this month.</p>}
    {rows.map(({data,rep,id,visitor,territory,cover,status})=><article className="report-entry fields" key={`${rep}:${id}`}>
      <div className="report-entry-heading"><div>
        <strong>{displayDate(data.started,{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}</strong>
        <small>{visitor}{territory&&` · ${territory}`}{cover&&' · Temporary cover'} · {data.outcome}</small>
      </div><span className="badge lilac">{status}</span></div>
      {data.review_previous&&data.review_current&&<p>Comparison · {displayDate(data.review_previous,{dateStyle:'medium'})} → {displayDate(data.review_current,{dateStyle:'medium'})}</p>}
      {data.review&&<div><strong>Purchase review</strong><p>{data.review}</p></div>}
      {data.blocker&&<div><strong>Blocker</strong><p>{data.blocker}</p></div>}
      {data.questions?.map((item,i)=><div key={i}><strong>{item.question}</strong><p>{item.answer}</p></div>)}
      {data.action&&<div><strong>Follow-up</strong><p>{data.action}{data.due&&` · Due ${displayDate(data.due)}`}</p></div>}
      {data.payment!=='None'&&<p>Collection · {data.payment}{data.amount?` · ${money(data.amount)}`:''} {data.reference}</p>}
      {(data.quantity>0||data.no_order)&&<p>Next order · {data.quantity?`${data.quantity} × ${data.order} requested`:data.no_order}</p>}
      {data.exception&&<p>Visit exception · {data.exception}</p>}
      {rep===pack.rep.code&&['Owner','Staff'].includes(data.outcome)&&!['Saved on device','Auto-cancelled'].includes(status)&&
        <SurveyPermission id={id} pack={pack} field={field} open={openConversation}/>}
    </article>)}
    {!!shop.history.length&&<details className="box"><summary>Historical visit logs</summary>
      {!historical.length&&<small>No historical logs for this month.</small>}
      {historical.map((log,i)=><div className="log" key={i}>
        <strong>{displayDate(log.day)} · {log.purpose || 'Visit'}</strong><p>{log.note || 'No remarks'}</p>
      </div>)}
    </details>}
  </div>
}
