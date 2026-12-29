import {useEffect, useRef, useState, type FormEvent} from 'react'
import {ArrowRight, X} from 'lucide-react'
import {api, closed, stamp, type Overview, type Row, type Thread, type Visit} from '../shared'
import {VisitReport} from './VisitReport'
import {OutletProfile} from './OutletProfile'

const reviewLabels:Record<string,string>={
  Return:'Return for clarification', 'Request pin correction':'Request outlet pin correction', Unresolved:'Leave unresolved',
}

function options(t:Thread,v?:Visit) {
  if(t.category==='Cover request')return closed(t)?['Reply']:['Approve cover','Decline cover','Reply']
  const resolver=t.messages.findLast(m=>['Resolve','Accept exception','Accept order','Reconcile'].includes(m.change))
  if(closed(t))return [...(t.state==='Resolved'&&resolver?.actor!=='Manager'?['Confirm']:[]),'Reopen','Reply']
  const choices=['Reply','Return','Unresolved','Dispute','Cancel']
  if(t.action_for==='Manager'&&['Requested','Reopened','Returned','Disputed'].includes(t.state))choices.push('Acknowledge')
  if(t.action_for==='Manager'&&t.state!=='In progress')choices.push('Start')
  if(t.category==='Review')return ['Return','Accept exception','Request pin correction','Unresolved',
    ...choices.filter(c=>c!=='Return'&&c!=='Unresolved')]
  if(t.category==='Collection')return v?.data.payment==='Promised'?choices:['Reconcile',...choices]
  if(t.category==='Order')return ['Accept order',...choices]
  return [...choices,'Resolve']
}

export function Details({row,d,close,refresh}:{
  row:Row;d:Overview;close:()=>void;refresh:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const {shop:s}=row
  const rep=d.reps.find(r=>r.code===s.rep)
  const handling=d.reps.find(r=>r.code===(row.visit?.cover?row.visit.rep:row.cover?.rep))
  const [thread,choose]=useState(row.thread?.thread||'')
  const [manualReview,setManualReview]=useState<Thread>()
  const t=d.threads.find(item=>item.thread===thread)||(manualReview?.thread===thread?manualReview:undefined)
  const [selectedVisit,setSelectedVisit]=useState(row.visit)
  const visit=t?d.visits.find(v=>v.id===t.visit&&v.rep===t.rep):selectedVisit
  const related=d.threads.filter(x=>x.code===s.code&&(x.category!=='Cover'||!x.visit))
  const [kind,setKind]=useState('Task')
  const [busy,saving]=useState(false)
  const [error,setError]=useState('')
  const [change,setChange]=useState('')
  const [outletShown,showOutlet]=useState(false)
  const [reviewReadyFor,setReviewReadyFor]=useState('')
  const visitKey=visit?visit.rep+':'+visit.id:''
  const waitingForReview=t?.category==='Review'&&visit&&reviewReadyFor!==visitKey
  const decision=useRef<HTMLSelectElement>(null)
  const focusDecision=useRef(false)
  const retry=useRef({signature:'',id:''})
  useEffect(()=>{dialog.current?.showModal()},[])
  useEffect(()=>{
    if (focusDecision.current && decision.current) {
      decision.current.closest('details')?.setAttribute('open','')
      decision.current.focus()
      focusDecision.current=false
    }
  },[thread,reviewReadyFor])
  function selectThread(key:string){
    choose(key)
    setChange('')
    setError('')
    showOutlet(false)
  }
  function checkEvidence(){
    if(!visit)return
    const key=visitKey+':Review'
    setReviewReadyFor(visitKey)
    if(!d.threads.some(item=>item.thread===key)){
      setManualReview({thread:key,rep:visit.rep,owner:s.rep,code:s.code,visit:visit.id,
        category:'Review',revision:0,due:'',state:'Requested',decision:'',action_for:'Manager',messages:[]})
    }
    if(thread===key&&decision.current){
      decision.current.closest('details')?.setAttribute('open','')
      decision.current.focus()
    }else{
      focusDecision.current=true
      if(thread!==key)selectThread(key)
    }
  }
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const due=String(data.get('due')||'')
    const note=String(data.get('note')||'').trim() || (change==='Acknowledge'?'Acknowledged.':change==='Confirm'?'Confirmed.':'')
    if(!note)return setError('Add a decision or instructions.')
    const body={code:s.code,category:t?.category||kind,revision:t?.revision||0,visit:t?.visit||'',
      rep:t?.rep||(kind==='Cover'?String(data.get('rep')):s.rep),
      change:t?change:'Assign',due:due||null,note,
      ...(change==='Approve cover'?{cover_rep:String(data.get('rep')||'')}:{})}
    const signature=JSON.stringify([thread,body])
    if(retry.current.signature!==signature)retry.current={signature,id:crypto.randomUUID()}
    const id=retry.current.id
    saving(true);setError('')
    try{
      await api('actions',{...body,id,thread:t?.thread||(kind==='Cover'?'cover:'+s.code+':'+due:id)})
      refresh()
    }catch(err){setError((err as Error).message);saving(false)}
  }
  const outletTask=t&&!closed(t)&&['Task','Master','Cover','Cover request','Promise'].includes(t.category)
  const notice=t&&t.action_for!=='Manager'
  const choosingCover=change==='Approve cover'||(!t&&kind==='Cover')
  return <dialog className="detail-dialog" aria-label={s.name} ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onClick={e=>{if(!busy&&e.target===dialog.current)close()}}>
    <div className="drawer">
      <div className="drawer-heading">
        <div><small>{rep?.territory}</small><h2>{s.name}</h2>
          <p>{handling?handling.name+' · Temporary cover':rep?.name} · {s.type} · {s.status||'Status unknown'}</p></div>
        <button aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button>
      </div>
      {outletTask&&<button className="detail-action" type="button" aria-expanded={outletShown}
        onClick={()=>showOutlet(!outletShown)}>{outletShown?'Hide outlet':'Open outlet'}</button>}
      {(!t||outletShown)&&<OutletProfile shop={s} overview={d} threads={d.threads.filter(x=>x.code===s.code)} effective={handling?.code}
        openThread={selectThread} openVisit={item=>{selectThread('');setSelectedVisit(item);requestAnimationFrame(()=>document.querySelector('dialog [aria-label="Visit report"]')?.scrollIntoView())}}/>}
      {(!!related.length||manualReview)&&<label>Outlet history
        <select value={thread} onChange={e=>selectThread(e.target.value)}>
          <option value="">New assignment</option>
          {manualReview&&!related.some(item=>item.thread===manualReview.thread)&&<option value={manualReview.thread}>GPS evidence review</option>}
          {related.map(item=><option key={item.thread} value={item.thread}>
            {item.category} · {item.state} {item.due?` · ${item.due}`:item.messages.at(-1)?` · ${stamp(item.messages.at(-1)!.at)}`:''}
          </option>)}
        </select>
      </label>}
      {visit&&<VisitReport visit={visit} overview={d} checkEvidence={checkEvidence}/>}
      {t&&<>
        <h3>{t.category} · {t.state} {t.due&&' · Due '+t.due}</h3>
        {t.resolution&&<p>BDM resolution · {t.resolution}</p>}
        {t.messages.map((message,i)=><article key={i}>
          <small>{message.actor==='Manager'?'Manager':d.reps.find(r=>r.code===message.actor)?.name||'Former BDM'} · {stamp(message.at)} · {message.change}</small><p>{message.note}</p>
        </article>)}
      </>}
      {waitingForReview?<p className="facts">Open the location comparison to continue to a review decision.</p>:
      <details className="decision-panel" key={thread} open={!notice||undefined}>
      <summary>{notice?'Respond to update':t?'Review decision':'Assignment details'}</summary>
      <form onSubmit={save}>
        {t?<label>Decision
          <select ref={decision} required value={change} onChange={e=>{setChange(e.target.value);setError('')}}>
            <option value="">Choose a decision</option>
            {options(t,visit).map(c=><option key={c} value={c}>{t.category==='Review'?reviewLabels[c]||c:c}</option>)}
          </select>
        </label>:<>
          <label>Assign work<select value={kind} onChange={e=>setKind(e.target.value)}>
            <option value="Task">Follow-up · {rep?.name||'Primary BDM'}</option>
            <option value="Master">Master correction · {rep?.name||'Primary BDM'}</option>
          </select></label>
        </>}
        {choosingCover&&<label>Covering BDM
            <select name="rep" required defaultValue=""><option disabled value="">Choose a BDM</option>
              {d.reps.filter(r=>r.code!==s.rep).map(r=><option key={r.code} value={r.code}>
                {r.name} · {r.territory} · {r.hasPlan?r.planned.length+' stops on '+d.day:'Plan unknown'}
              </option>)}</select>
            <small>Confirm travel and availability. Both BDMs receive this date.</small>
          </label>}
        {(choosingCover||(!['Cover','Cover request'].includes(t?.category||'')&&!(t&&closed(t))&&!['Acknowledge','Confirm','Reply'].includes(change)))&&<label>
          {choosingCover?'Cover date':t?'Change deadline (optional)':'Due date'}
          <input key={choosingCover?'cover-date':'deadline'} name="due" required={!t||choosingCover} type="date" min={d.today}
            defaultValue={choosingCover?(t?.due&&t.due>=d.today?t.due:d.day<d.today?d.today:d.day):t?'':d.day<d.today?d.today:d.day}/>
        </label>}
        <label>Message to BDM<textarea name="note" required={!['Acknowledge','Confirm'].includes(change)} maxLength={500} rows={3}
          placeholder="Give the reason, next step or supporting reference"/></label>
        {error&&<p role="alert">{error}</p>}
        <button className="primary" disabled={busy||!!t&&!change}>{busy?'Saving…':t?'Send decision':'Assign work'} <ArrowRight size={17}/></button>
      </form></details>}
      {notice&&<button type="button" disabled={busy} onClick={close}>Done</button>}
    </div>
  </dialog>
}
