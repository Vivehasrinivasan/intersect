export type Rep = {
  code:string; name:string; territory:string; sync:string|null; planned:string[]
  original:string[]|null; hasPlan:boolean; changes:{revision?:number;reason:string;at:string;stops:string[];before?:string[]|null}[]
}
export type Shop = {
  code:string; name:string; type:string; rep:string; status:string; period:string; eligible:boolean
  current:number; gap:number; score:number; age:number|null; recovery:boolean; reason:string
  resumed:boolean; pin:boolean; contact:boolean; shared:boolean; nearby:boolean; reports:number
  billing?:{month:string;units:number|null;value:number|null}[]
}
export type Visit = {
  id:string; rep:string; at:string; day:string; flags:string[]; accuracy:number|null
  captured?:string|null
  notes_updated?:string
  amended_at?:string
  survey_archived?:boolean
  survey_repeat?:number
  survey_match?:boolean
  cover?:boolean
  accepted:boolean; supported:boolean
  data:{
    code:string; started:string; finished:string; outcome:string; exception:string; review:string
    review_previous?:string|null; review_current?:string|null
    blocker:string; action:string; assignee:string; due:string|null; payment:string; amount:number
    reference:string; order:string; quantity:number; no_order:string; recap:string
    questions?:{question:string;answer:string}[]
  }
  evidence:{status:string; metres?:number; card?:string; proximity?:string; ambiguous?:boolean}
}
export type Thread = {
  thread:string; rep:string; owner:string; code:string; visit:string; category:string
  revision:number; due:string; decision:string; state:string; resolution?:string
  action_for?:'BDM'|'Manager'|null
  confirmation_for?:'BDM'|'Manager'
  correction_kind?:'report'|'order'|'collection'|null
  edit_requested?:boolean
  archived?:boolean
  request?:string|null
  messages:{actor:string; at:string; change:string; note:string; correction?:string}[]
}
export type Overview = {
  today:string; day:string; synced:string; cohort:string[]; frozen:boolean
  pendingCover:number; conversationVersion:number
  shops:Shop[]; reps:Rep[]; visits:Visit[]; threads:Thread[]
}
export type Person = Pick<Rep,'code'|'name'|'territory'>
export type CoverOutlet = {code:string; name:string; territory:string; type:string; contact:string}
export type CoverRequest = {id:string; day:string; created:string; reason:string; note:string;
  state:'Pending'|'Approved'|'Declined'|'Cancelled'; revision:number; owner:Person|null;
  shops:(CoverOutlet & {assigned:Person|null;completed:Person|null;removed:boolean})[]}
export type CoverDetail = CoverRequest & {available:CoverOutlet[]; team:Person[];
  changes:{at:string;change:string;outlet:CoverOutlet;name:string}[]}
export type CoverCandidates = {target:number;mapped:boolean;candidates:(Person & {
  km:number|null;captured:string|null;accuracy:number|null;load:number;has_plan:boolean;
  week:{day:string;stops:(CoverOutlet & {cover:boolean})[]}[]
})[]}
export type Row = {shop:Shop; visit?:Visit; thread?:Thread; cover?:Thread; detail?:string; label?:string; openSurvey?:boolean}
export type Account = {local:boolean; name:string; signedIn:boolean}
export const money = (v:number) => '₹'+ Math.round(v).toLocaleString('en-IN')
export const stamp = (s:string) => new Date(s).toLocaleString('en-IN',{
  timeZone:'Asia/Kolkata',day:'numeric', month:'short',hour:'numeric',minute:'2-digit'})
export const dateLabel = (s:string) => new Intl.DateTimeFormat('en-IN',{
  timeZone:'Asia/Kolkata',dateStyle:'medium'}).format(new Date(s))
export const month = (s:string) => new Date(s+'-01').toLocaleString('en-IN',{
  timeZone:'Asia/Kolkata',month:'short',year:'numeric'})
export const closed = (t:Thread)=>!!t.archived||(!t.edit_requested&&['Resolved','Confirmed','Cancelled'].includes(t.state))
export const chat = (v:Visit)=>['Owner','Staff'].includes(v.data.outcome)
export const survey = (v:Visit)=>chat(v)&&v.evidence.status!=='Auto-cancelled'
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
    signal:AbortSignal.timeout(path==='overview'||path.startsWith('overview?')?45000:25000),
    body:body?JSON.stringify(body):undefined})
  if(!res.ok){
    if(res.status===401 && path!=='login') location.replace('/')
    const data=await res.json().catch(()=>({}))
    throw Error(Array.isArray(data.detail)?data.detail[0].msg:data.detail||'Server unavailable')
  }
  return res.json()
}
