import { chat, closed, issues, missed, money, physical, type Overview, type Row, type Shop, type Rep } from '../shared'

export function metrics(d:Overview, team:Rep[], type:string, dateFilter=''){
  const who=new Set(team.map(r=>r.code))
  const directory=new Map(d.shops.map(s=>[s.code,s]))
  const people=new Map(d.reps.map(rep=>[rep.code,rep]))
  const person=(id:string)=>people.get(id)?.name||'Former BDM'
  const covers=d.threads.filter(t=>t.category==='Cover' && t.due===d.day &&
    t.state!=='Cancelled' && directory.has(t.code) && (!type||directory.get(t.code)?.type===type))
  const assignedCover=new Map(covers.map(t=>[t.code,t]))
  const shops=d.shops.filter(s=>who.has(s.rep) && (!type||type===s.type))
  const dailyShops=d.shops.filter(s=>who.has(assignedCover.get(s.code)?.rep||s.rep) && (!type||type===s.type))
  const codes=new Set(shops.map(s=>s.code))
  const all=d.visits.filter(v=>codes.has(v.data.code)||(v.cover&&who.has(v.rep)&&(!type||directory.get(v.data.code)?.type===type)))
  const today=all.filter(v=>v.day===d.day)
  const byVisit=new Map(d.visits.map(v=>[v.rep+v.id,v]))
  const work:Row[]=d.threads.filter(t=>!['Cover','Cover request'].includes(t.category)&&
    (codes.has(t.code)||(who.has(t.rep)&&directory.has(t.code)&&(!type||directory.get(t.code)?.type===type)))).map(t=>({
    shop:directory.get(t.code)!, thread:t, visit:byVisit.get(t.rep+t.visit)
  }))
  const urgent=(r:Row)=> r.thread?.state==='Disputed' || r.visit?.data.recap==='Disputed' ||
    r.visit?.data.payment==='Disputed'
  const order=(r:Row)=>urgent(r)?0:r.thread!.due && r.thread!.due<d.today?1:
    r.thread!.category==='Review'?2:r.thread!.category==='Promise'?3:4
  const scoped=work.filter(r=>!dateFilter || r.thread?.due===dateFilter || r.visit?.day===dateFilter ||
    r.thread?.messages.some(m=>m.at.slice(0,10)===dateFilter))
  const open=scoped.filter(r=>!closed(r.thread!)).sort((a,b)=>order(a)-order(b)||
    (a.thread!.due||'9999').localeCompare(b.thread!.due||'9999')||
    (a.visit?.at||a.thread!.messages[0]?.at||'').localeCompare(b.visit?.at||b.thread!.messages[0]?.at||''))
  const history=scoped.filter(r=>closed(r.thread!))
  const actionable=open.filter(r=>r.thread!.action_for==='Manager')
  const waiting=open.filter(r=>r.thread!.action_for==='BDM')
  const lastResponse=(r:Row)=>r.thread!.messages.findLast(m=>m.actor!=='Manager' &&
    ['Reply','Correct','Resolve','Dispute','Reopen'].includes(m.change))
  const responses=scoped.flatMap(row=>{
    const message=lastResponse(row)
    return message?[{...row,detail:message.note,responseAt:message.at}]:[]
  }).sort((a,b)=>b.responseAt.localeCompare(a.responseAt))
  const row=(shop:Shop):Row=>({shop,cover:assignedCover.get(shop.code)})
  const gaps=shops.filter(missed).sort((a,b)=>b.current-a.current).map(shop=>({
    shop,label:'Missed biller',detail:money(shop.current)+' billed · No historical report'}))
  const master=shops.filter(issues).map(shop=>({shop,label:'Master data',detail:issues(shop)}))
  const risks=shops.filter(s=>s.gap>0).sort((a,b)=>b.gap-a.gap).map(shop=>({
    shop,label:shop.recovery?'Billing stopped':'Declining',detail:money(shop.gap)+' below average'}))
  const commercial=work.filter(r=>r.visit?.day===d.day && ['Order','Collection'].includes(r.thread!.category))
  const eligible=new Set(d.cohort)
  const covered=new Set(today.filter(v=>chat(v)&&v.supported).map(v=>v.data.code))
  const base=dailyShops.filter(s=>eligible.has(s.code))
  const reached=base.filter(s=>covered.has(s.code))
  const activity=today.map(visit=>({shop:directory.get(visit.data.code)!,visit,label:visit.data.outcome,
    detail:visit.data.blocker||visit.data.exception||visit.data.action}))
  const routeTeam=team.map(r=>({...r,planned:[
    ...r.planned.filter(code=>!assignedCover.has(code)),
    ...covers.filter(t=>t.rep===r.code).map(t=>t.code),
  ]}))
  const stops=routeTeam.flatMap(r=>r.planned.flatMap(code=>{
    const shop=directory.get(code)
    if(!shop||type&&shop.type!==type)return []
    const cover=assignedCover.get(code)
    const entries=d.visits.filter(v=>v.day===d.day && v.data.code===code && (v.rep===r.code||!!cover&&v.cover))
    const visit=entries.find(chat)||entries.find(physical)||entries.find(v=>v.data.outcome==='Skipped')
    const label=!visit?'Outstanding':chat(visit)?'Conversation':physical(visit)?'Attempt':'Skipped'
    return [{shop,label,visit,cover,detail:(cover?person(cover.rep)+' · Temporary cover':r.name)+
      (!cover&&r.original&&!r.original.includes(code)?' · Added later':'')}]
  }))
  const distinct=(rows:Row[])=>rows.filter((r,i)=>rows.findIndex(x=>x.shop.code===r.shop.code)===i)
  const assigned=new Set(work.filter(r=>!closed(r.thread!)).map(r=>r.shop.code))
  const backlog=distinct([...gaps,...risks,...master]).filter(r=>!assigned.has(r.shop.code))
  const queue:Record<string,Row[]>={
    'Open work':actionable, 'Suggestions':backlog, 'Evidence':actionable.filter(r=>r.thread!.category==='Review'),
    'Promises':actionable.filter(r=>['Promise','Task','Cover','Master'].includes(r.thread!.category)),
    'Overdue':actionable.filter(r=>r.thread!.due && r.thread!.due<d.today),
    'Trade':actionable.filter(r=>['Order','Collection'].includes(r.thread!.category)),
    'Waiting on BDM':waiting, 'BDM responses':responses,
    'Missed billers':gaps, 'Decline':risks,'Master data':master,'Closed':history
  }
  const coverage:Record<string,Row[]>={
    'Eligible':base.map(row),'Covered':reached.map(row),
    'Uncovered':base.filter(s=>!covered.has(s.code)).map(row),
    'Historical reach':shops.filter(s=>s.reports).map(row),'Missed billers':gaps,
    'Billing stopped':risks.filter(r=>r.shop.recovery),'Billed again':shops.filter(s=>s.resumed).map(row),
    'Longest wait':[...shops].sort((a,b)=>(b.age??Infinity)-(a.age??Infinity)).map(row),
    'Master data':master
  }
  const beats:Record<string,Row[]>={'Planned':stops}
  for(const name of ['Outstanding','Conversation','Attempt','Skipped'])beats[name]=stops.filter(s=>s.label===name)
  beats['Added']=stops.filter(s=>s.detail.endsWith(' · Added later'))
  beats['Cover']=covers.filter(t=>who.has(t.rep)||who.has(t.owner)).map(thread=>({
    shop:directory.get(thread.code)!,cover:thread,label:'Temporary cover',detail:person(thread.rep)
  }))
  beats['Removed']=team.flatMap(r=>(r.original||[]).filter(c=>codes.has(c)&&!r.planned.includes(c))
    .map(c=>({shop:directory.get(c)!,detail:r.changes.at(-1)?.reason})))
  const visits:Record<string,Row[]>={'Submissions':activity,'Conversations':activity.filter(r=>chat(r.visit)),
    'Attempts':activity.filter(r=>physical(r.visit)&&!chat(r.visit)),
    'Accepted exceptions':activity.filter(r=>r.visit.accepted),'Calls':activity.filter(r=>r.visit.data.outcome==='Call'),
    'Unplanned':activity.filter(r=>physical(r.visit)&&!team.find(p=>p.code===r.visit.rep)?.planned.includes(r.shop.code)
      && !covers.some(t=>t.code===r.shop.code && t.rep===r.visit.rep))}
  const orders=commercial.filter(r=>r.thread!.category==='Order')
  const payments=commercial.filter(r=>r.thread!.category==='Collection')
  const trade:Record<string,Row[]>={'Orders':orders,'Accepted orders':orders.filter(r=>r.thread!.decision==='Accept order'&&closed(r.thread!)),
    'Reported':payments.filter(r=>r.visit!.data.payment==='Reported'),
    'Reconciled':payments.filter(r=>r.thread!.decision==='Reconcile'&&closed(r.thread!)),
    'Promised':payments.filter(r=>r.visit!.data.payment==='Promised'),
    'Disputed':payments.filter(r=>r.visit!.data.payment==='Disputed'||r.thread!.state==='Disputed')}
  const repeatOutlets=new Set(all.filter(v=>v.survey_repeat).map(v=>v.data.code))
  const repeatSurveys=d.visits.filter(v=>v.survey_repeat&&repeatOutlets.has(v.data.code)).map(visit=>({
    shop:directory.get(visit.data.code)!,visit
  }))
  const archivedSurveys=all.filter(v=>v.survey_archived).map(visit=>({
    shop:directory.get(visit.data.code)!,visit
  }))
  return {shops,queue,coverage,beats,visits,trade,repeatSurveys,archivedSurveys,team:routeTeam}
}
export type Metrics=ReturnType<typeof metrics>
