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
  const names=new Map(d.shops.map(shop=>[shop.code,shop.name]))
  const stops=(codes?:string[]|null)=>codes==null?'Previous plan unavailable':
    codes.map(code=>names.get(code)||'Outlet name unavailable').join(' → ')||'No stops'
  return <section className="card team"><h2><Users size={20}/> Team refresh</h2>
    <p>Field packs are marked stale after 15 minutes. Offline work appears after sync.</p>
    <div className="team-grid">{m.team.map(r=><div className="team-member" key={r.code}>
      <button onClick={()=>select(r.code)}>
        <span><strong>{r.name}</strong><small>{r.territory}</small></span>
        <span className={'pill'+(stale(r,d)?' warn':'')}>{r.sync?(stale(r,d)?'Stale':'Synced'):'Unseen'}</span>
        <small className="team-meta">{r.sync?stamp(r.sync)+' IST · ':''}
          {!r.hasPlan?'Week not downloaded':r.planned.length+' planned'}
          {r.original===null?' · Baseline unavailable':''}</small>
      </button>
      {!!r.changes.length && <details><summary>Beat revisions ({r.changes.length})</summary>
        <div className="report-table-wrap"><table className="report-table revision-table">
          <thead><tr><th>Revision</th><th>Saved at</th><th>Reason</th><th>Previous stops</th><th>Revised stops</th></tr></thead>
          <tbody>{r.changes.map((c,i)=><tr key={c.revision??i}><td>{c.revision??i+1}</td><td>{stamp(c.at)}</td>
            <td>{c.reason}</td><td>{stops(c.before)}</td><td>{stops(c.stops)}</td></tr>)}</tbody>
        </table></div></details>}
    </div>)}</div>
  </section>
}

export function Summary({data,tab,choose,selected}:{data:Record<string,Row[]>;tab:string;choose:(s:string)=>void;selected:string}){
  return <div className="stats" aria-label={tab+' views'}>{Object.entries(data).map(([key,rows])=>{
    const orders=key.includes('order')||key==='Orders'
    const total=tab==='Commercial'?rows.reduce((sum,r)=>sum+(orders?r.visit!.data.quantity:r.visit!.data.amount),0):0
    return <button key={key} aria-pressed={selected===key} onClick={()=>choose(key)}>
      <span>{key}</span><b>{rows.length}</b>{tab==='Commercial'&& <small>{orders?total+' units':money(total)}</small>}
    </button>
  })}</div>
}
