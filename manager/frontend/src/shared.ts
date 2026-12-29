export type Rep = {
  code:string; name:string; territory:string; sync:string|null; planned:string[]
  original:string[]|null; hasPlan:boolean; changes:{reason:string;at:string;stops:string[]}[]
}
export type Shop = {
  code:string; name:string; type:string; rep:string; status:string; period:string; eligible:boolean
  current:number; gap:number; score:number; age:number|null; recovery:boolean; reason:string
  resumed:boolean; pin:boolean; contact:boolean; shared:boolean; nearby:boolean; reports:number
}
export type Visit = {
  id:string; rep:string; at:string; day:string; flags:string[]; accuracy:number|null
  accepted:boolean; supported:boolean
  data:{
    code:string; started:string; finished:string; outcome:string; exception:string; review:string
    blocker:string; action:string; assignee:string; due:string; payment:string; amount:number
    reference:string; order:string; quantity:number; no_order:string; recap:string
  }
  evidence:{status:string; metres?:number; card?:string; proximity?:string}
}
export type Thread = {
  thread:string; rep:string; owner:string; code:string; visit:string; category:string
  revision:number; due:string; decision:string; state:string; resolution?:string
  messages:{actor:string; at:string; change:string; note:string}[]
}
export type Overview = {
  today:string; day:string; synced:string; cohort:string[]; frozen:boolean
  shops:Shop[]; reps:Rep[]; visits:Visit[]; threads:Thread[]
}
export type Row = {shop:Shop; visit?:Visit; thread?:Thread; detail?:string; label?:string}
export type Account = {local:boolean; name:string; signedIn:boolean}
export const money = (v:number) => '₹'+ Math.round(v).toLocaleString('en-IN')
export const stamp = (s:string) => new Date(s).toLocaleString('en-IN',{
  timeZone:'Asia/Kolkata',day:'numeric', month:'short',hour:'numeric',minute:'2-digit'})
export const month = (s:string) => new Date(s+'-01').toLocaleString('en-IN',{
  timeZone:'Asia/Kolkata',month:'short',year:'numeric'})
export const closed = (t:Thread)=>['Resolved','Confirmed','Cancelled'].includes(t.state)
export const chat = (v:Visit)=>['Owner','Staff'].includes(v.data.outcome)
export const physical = (v:Visit)=>!['Cover request','Call','Skipped'].includes(v.data.outcome)
export const missed = (s:Shop)=>s.current>0 && !s.reports
export const issues = (s:Shop)=>[
  s.shared && 'Shared pin', !s.pin && 'Missing pin', !s.contact && 'Check contact',
  s.nearby && 'Adjacent shop', !s.eligible && 'Account review'
].filter(Boolean).join(' · ')
export const stale = (r:Rep, d:Overview)=>!r.sync || Date.parse(d.synced)-Date.parse(r.sync)>15*60000

export async function api<T>(path:string, body?:unknown):Promise<T>{
  const res=await fetch('/api/'+path,{method:body?'POST':'GET',cache:'no-store',
    headers:{'Content-Type':'application/json','X-Beatline':'1'},
    signal:AbortSignal.timeout(25000),body:body?JSON.stringify(body):undefined})
  if(!res.ok){
    if(res.status===401 && path!=='login') location.replace('/')
    const data=await res.json().catch(()=>({}))
    throw Error(Array.isArray(data.detail)?data.detail[0].msg:data.detail||'Server unavailable')
  }
  return res.json()
}
