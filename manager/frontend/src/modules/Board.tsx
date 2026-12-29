import {ArrowUpRight, ChevronRight, Clock3, MessageSquareText, ReceiptIndianRupee, ShieldAlert, Users} from 'lucide-react'
import type { Metrics } from './metrics'
import { missed, money, month, stale, stamp, type Overview, type Row } from '../shared'

export function Board({m,pick,territory}:{m:Metrics;pick:(key:string)=>void;territory:(code:string)=>void}) {
  const bars=m.team.map(r=>{
    const shops=m.shops.filter(s=>s.rep===r.code&&s.current>0)
    const count=shops.filter(missed).length
    return {...r,count,total:shops.length,rate:count/(shops.length||1)}
  }).sort((a,b)=>b.count-a.count||b.rate-a.rate||a.territory.localeCompare(b.territory))
  const max=Math.max(1,...bars.map(t=>t.count))
  const billed=bars.reduce((sum,r)=>sum+r.total,0)
  const count=m.queue['Missed billers'].length
  return <div className="board">
    <section className="chart">
      <div className="spread"><h2>Missed billing outlets</h2>
        <span>{m.shops[0] && month(m.shops[0].period)} · Historical</span></div>
      <button className="total" onClick={()=>pick('Missed billers')}>
        <b>{count}</b> of {billed} billers without a visit log <ArrowUpRight size={17}/>
      </button>
      <div className="bars">
        {bars.map(r=><button key={r.code} onClick={()=>territory(r.code)}
            title={r.name+' · '+r.count+' of '+r.total+' missed ('+Math.round(100*r.rate)+'%)'}>
          <span>{r.territory}</span><div><i style={{width:100*r.count/max+'%'}}/></div>
          <b>{r.count}</b>
        </button>)}
      </div>
    </section>
    <section className="card workload">
      <h2>Field inbox</h2>
      {([['Evidence',ShieldAlert,'Evidence reviews'],['Promises',MessageSquareText,'Support & promises'],
         ['Trade',ReceiptIndianRupee,'Orders & collections'],['Overdue',Clock3,'Overdue actions']] as const)
        .map(([key,Icon,title])=><button key={key} onClick={()=>pick(key)}>
        <i><Icon size={18}/></i>{title}<b>{m.queue[key].length}</b><ChevronRight size={16}/></button>)}
    </section>
  </div>
}

export function Team({m,d,select}:{m:Metrics;d:Overview;select:(rep:string)=>void}){
  return <section className="card team"><h2><Users size={20}/> Team refresh</h2>
    <p>Last field pack requested · A gap over 15 minutes is marked stale. Offline work appears after sync.</p>
    <div>{m.team.map(r=><div key={r.code}>
      <button onClick={()=>select(r.code)}>
        <strong>{r.name}</strong> · {r.territory}
        <small className={stale(r,d)?'warn':''}>
          {r.sync?(stale(r,d)?'Stale · ':'')+stamp(r.sync):'No sync recorded'}
        </small>
        <small>{!r.hasPlan?'Week not downloaded':r.planned.length+' planned'}
          {r.original===null?' · Baseline unavailable':''}</small>
      </button>
      {!!r.changes.length && <details><summary>Beat revisions ({r.changes.length})</summary>
        {r.changes.map((c,i)=><p key={i}>{stamp(c.at)} · {c.reason} · {c.stops.join(', ')||'No stops'}</p>)}</details>}
    </div>)}</div>
  </section>
}

export function Summary({data,tab,choose,selected}:{data:Record<string,Row[]>;tab:string;choose:(s:string)=>void;selected:string}){
  return <div className="stats">{Object.entries(data).map(([key,rows])=>{
    const orders=key.includes('order')||key==='Orders'
    const total=tab==='Commercial'?rows.reduce((sum,r)=>sum+(orders?r.visit!.data.quantity:r.visit!.data.amount),0):0
    return <button key={key} className={selected===key?'chosen':''} onClick={()=>choose(key)}>
      {key}<b>{rows.length}</b>{tab==='Commercial'&& <small>{orders?total+' units':money(total)}</small>}
    </button>
  })}</div>
}
