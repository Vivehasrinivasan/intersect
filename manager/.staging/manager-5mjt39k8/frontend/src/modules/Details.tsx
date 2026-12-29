import {useEffect, useRef, useState, type FormEvent} from 'react'
import {ArrowRight, X} from 'lucide-react'
import {api, closed, stamp, survey, type Overview, type Row, type Thread, type Visit} from '../shared'
import {VisitReport} from './VisitReport'
import {OutletProfile} from './OutletProfile'

const reviewLabels:Record<string,string>={
  Reply:'Send a message', Return:'Return for clarification', 'Return report':'Return survey for revision',
  'Request pin correction':'Request outlet pin correction', Unresolved:'Leave unresolved', Resolve:'Mark complete',
  'Approve survey':'Approve survey', 'Decline edit':'Decline edit request',
  'Archive survey':'Remove from reports', 'Restore survey':'Restore to reports',
}

function options(t:Thread,v?:Visit) {
  if(t.category==='Survey'){
    if(t.archived)return ['Restore survey','Reply']
    return ['Return report',...(!t.correction_kind&&!t.edit_requested&&t.state!=='Resolved'?['Approve survey']:[]),
      ...(t.edit_requested?['Decline edit']:[]),'Reply','Archive survey']
  }
  if(t.category==='Cover request')return closed(t)?['Reply']:['Approve cover','Decline cover','Reply']
  if(closed(t))return [...(t.confirmation_for==='Manager'||t.state==='Resolved'&&!!t.resolution&&!t.revision?['Confirm']:[]),'Reopen','Reply']
  if(v?.evidence.status==='Auto-cancelled')return ['Reply','Unresolved','Cancel']
  const waiting=t.action_for==='BDM'
  const choices=['Reply','Return','Cancel']
  if(t.category==='Review')return [
    ...(!t.correction_kind?['Accept exception']:[]),
    ...(['Owner','Staff'].includes(v?.data.outcome||'')?['Return report']:[]),
    'Return','Request pin correction','Unresolved','Reply','Cancel']
  if(t.category==='Collection')return [
    ...(!t.correction_kind&&v?.data.payment!=='Promised'?['Reconcile']:[]),
    'Request correction','Unresolved',...choices]
  if(t.category==='Order')return [...(!t.correction_kind?['Accept order']:[]),'Request correction','Unresolved',...choices]
  return waiting?choices:[...choices,'Resolve','Acknowledge',...(t.state!=='In progress'?['Start']:[])]
}

export function Details({row,d,close,refresh,reload}:{
  row:Row;d:Overview;close:()=>void;refresh:()=>Promise<boolean|undefined>;reload:()=>Promise<boolean|undefined>
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const {shop:s}=row
  const rep=d.reps.find(r=>r.code===s.rep)
  const handling=d.reps.find(r=>r.code===(row.visit?.cover?row.visit.rep:row.cover?.rep))
  const [thread,choose]=useState(row.thread?.thread||(row.openSurvey&&row.visit?row.visit.rep+':'+row.visit.id+':Survey':''))
  const [manualReview,setManualReview]=useState<Thread>()
  const [selectedVisit,setSelectedVisit]=useState(row.visit)
  const baseVisit=selectedVisit&&(d.visits.find(v=>v.id===selectedVisit.id&&v.rep===selectedVisit.rep)||selectedVisit)
  const surveyKey=baseVisit&&baseVisit.rep+':'+baseVisit.id+':Survey'
  const manualSurvey:Thread|undefined=baseVisit&&surveyKey&&thread===surveyKey?
    {thread:surveyKey,rep:baseVisit.rep,owner:s.rep,code:s.code,visit:baseVisit.id,
      category:'Survey',revision:0,state:'Submitted',due:'',decision:'',messages:[]}:undefined
  const t=d.threads.find(item=>item.thread===thread)||(manualReview?.thread===thread?manualReview:manualSurvey)
  const visit=t?d.visits.find(v=>v.id===t.visit&&v.rep===t.rep):
    baseVisit
  const related=d.threads.filter(x=>x.code===s.code&&(x.category!=='Cover'||!x.visit))
  const [kind,setKind]=useState('Task')
  const [busy,saving]=useState(false)
  const [error,setError]=useState('')
  const [change,setChange]=useState('')
  const [note,setNote]=useState('')
  const [outletShown,showOutlet]=useState(false)
  const [reviewReadyFor,setReviewReadyFor]=useState('')
  const visitKey=visit?visit.rep+':'+visit.id:''
  const [editingRevision,setEditingRevision]=useState<number>()
  const updated=editingRevision!==undefined&&editingRevision!==t?.revision
  const waitingForReview=t?.category==='Review'&&visit&&!t.revision&&reviewReadyFor!==visitKey
  const decision=useRef<HTMLSelectElement>(null)
  const reportSection=useRef<HTMLDivElement>(null)
  const historySection=useRef<HTMLElement>(null)
  const responsePanel=useRef<HTMLDetailsElement>(null)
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
    setNote('')
    setEditingRevision(undefined)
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
    if(updated)return
    const data=new FormData(e.currentTarget)
    const due=String(data.get('due')||'')
    const message=note.trim() || (change==='Acknowledge'?'Acknowledged.':change==='Confirm'?'Confirmed.':'')
    if(!message)return setError('Add a decision or instructions.')
    if(t&&!options(t,visit).includes(change))return setError('Choose a decision available for the latest update.')
    if(change==='Accept exception'&&reviewReadyFor!==visitKey)return setError('Check GPS evidence before accepting the exception.')
    const body={code:s.code,category:t?.category||kind,revision:t?.revision||0,visit:t?.visit||'',
      rep:t?.rep||(kind==='Cover'?String(data.get('rep')):s.rep),
      change:t?change:'Assign',due:due||null,note:message,
      ...(change==='Approve cover'?{cover_rep:String(data.get('rep')||'')}:{})}
    const signature=JSON.stringify([thread,body])
    if(retry.current.signature!==signature)retry.current={signature,id:crypto.randomUUID()}
    const id=retry.current.id
    saving(true);setError('')
    try{
      const key=t?.thread||(kind==='Cover'?'cover:'+s.code+':'+due:id)
      await api('actions',{...body,id,thread:key})
      await refresh()
      selectThread(key)
    }catch(err){
      setError((err as Error).message)
      await reload()
    }finally{saving(false)}
  }
  const outletTask=t&&!closed(t)&&['Task','Master','Cover','Cover request','Promise'].includes(t.category)
  const notice=t&&t.action_for!=='Manager'&&t.category!=='Survey'
  const choosingCover=change==='Approve cover'||(!t&&kind==='Cover')
  function goToResponse(){
    if(!responsePanel.current)return
    responsePanel.current.open=true
    const target=decision.current || responsePanel.current.querySelector('select')
    target?.focus()
  }
  return <dialog className="detail-dialog" aria-label={s.name} ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onClick={e=>{if(!busy&&e.target===dialog.current)close()}}>
    <div className="drawer">
      <div className="drawer-heading">
        <div><small>{rep?.territory}</small><h2>{s.name}</h2>
          <p>{handling?handling.name+' · Temporary cover':rep?.name} · {s.type} · {s.status||'Status unknown'}</p></div>
        <button aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button>
      </div>
      {(visit||t)&&<div className="drawer-shortcuts" role="group" aria-label="Jump within outlet">
        {visit&&<button type="button" onClick={()=>reportSection.current?.focus()}>Visit report</button>}
        {t&&<button type="button" onClick={()=>historySection.current?.focus()}>Conversation</button>}
        {!waitingForReview&&<button type="button" onClick={goToResponse}>
          {!t?'Assign work':t.category==='Survey'?'Survey action':'Respond'}
        </button>}
      </div>}
      {outletTask&&<button className="detail-action" type="button" aria-expanded={outletShown}
        onClick={()=>showOutlet(!outletShown)}>{outletShown?'Hide outlet':'Open outlet'}</button>}
      {(!t&&!visit||outletShown)&&<OutletProfile shop={s} overview={d} threads={d.threads.filter(x=>x.code===s.code)} effective={handling?.code}
        openThread={selectThread} openVisit={item=>{selectThread('');setSelectedVisit(item);requestAnimationFrame(()=>document.querySelector('dialog [aria-label="Visit report"]')?.scrollIntoView())}}/>}
      {(!!related.length||manualReview||manualSurvey)&&<label>Conversation
        <select value={thread} onChange={e=>selectThread(e.target.value)}>
          <option value="">New assignment</option>
          {manualReview&&!related.some(item=>item.thread===manualReview.thread)&&<option value={manualReview.thread}>GPS evidence review</option>}
          {manualSurvey&&!related.some(item=>item.thread===manualSurvey.thread)&&<option value={manualSurvey.thread}>Survey review</option>}
          {related.map(item=><option key={item.thread} value={item.thread}>
            {item.category} · {item.state} {item.due?` · ${item.due}`:item.messages.at(-1)?` · ${stamp(item.messages.at(-1)!.at)}`:''}
          </option>)}
        </select>
      </label>}
      {visit&&survey(visit)&&t?.category!=='Survey'&&<button className="detail-action" type="button" onClick={()=>{
        setSelectedVisit(visit);selectThread(visit.rep+':'+visit.id+':Survey')
      }}>{visit.survey_archived?'Manage archived survey':'Survey review and permissions'}</button>}
      {visit&&<div ref={reportSection} className="drawer-target" tabIndex={-1}>
        <VisitReport visit={visit} overview={d} checkEvidence={checkEvidence}/>
      </div>}
      {t&&<section className="manager-conversation drawer-target" ref={historySection} tabIndex={-1} aria-label="Conversation history">
        <h3>{t.category==='Survey'?'Survey review':t.category} · {t.archived?'Archived':t.edit_requested?'Edit requested':
          t.category==='Survey'&&t.state==='Resolved'?'Approved':t.state} {t.due&&' · Due '+t.due}</h3>
        {t.action_for&&<p className="facts">{t.action_for==='BDM'?'Waiting on the BDM':'Waiting on manager'}</p>}
        {t.resolution&&<p>BDM resolution · {t.resolution}</p>}
        {!t.messages.length&&<p>No messages on this action yet.</p>}
        {t.messages.map((message,i)=><article className={message.actor==='Manager'?'from-manager':undefined} key={i}>
          <small>{message.actor==='Manager'?'Manager':d.reps.find(r=>r.code===message.actor)?.name||'Former BDM'} · {stamp(message.at)} · {message.correction?'Revised '+message.correction:message.change}</small><p>{message.note}</p>
        </article>)}
      </section>}
      {waitingForReview?<p className="facts">Open the location comparison to continue to a review decision.</p>:
      <details className="decision-panel" ref={responsePanel} key={thread} open={!notice||undefined}>
      <summary>{notice?'Respond to update':t?.category==='Survey'?'Survey action':t?'Review decision':'Assignment details'}</summary>
      <form onSubmit={save}>
        {t?<label>Decision
          <select ref={decision} required value={change} onChange={e=>{
            setChange(e.target.value);setEditingRevision(current=>current??t.revision);setError('')
          }}>
            <option value="">Choose a decision</option>
            {options(t,visit).map(c=><option key={c} value={c}>
              {c==='Return report'&&t.edit_requested?'Approve edit request':reviewLabels[c]||c}
            </option>)}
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
        {(choosingCover||(!['Cover','Cover request','Survey'].includes(t?.category||'')&&!(t&&closed(t))&&!['Acknowledge','Confirm','Reply'].includes(change)))&&<label>
          {choosingCover?'Cover date':t?'Change deadline (optional)':'Due date'}
          <input key={choosingCover?'cover-date':'deadline'} name="due" required={!t||choosingCover} type="date" min={d.today}
            onChange={()=>{if(t)setEditingRevision(current=>current??t.revision)}}
            defaultValue={choosingCover?(t?.due&&t.due>=d.today?t.due:d.day<d.today?d.today:d.day):t?'':d.day<d.today?d.today:d.day}/>
        </label>}
        <label>Message to BDM<textarea name="note" value={note} onChange={e=>{
          setNote(e.target.value);if(t)setEditingRevision(current=>current??t.revision)
        }} required={!['Acknowledge','Confirm'].includes(change)} maxLength={500} rows={3}
          placeholder={change==='Archive survey'?'Why are you removing this survey from reports?':
            change==='Return report'?'Which survey answers or comparison dates need revising?':
            change==='Request correction'?'Which amount, reference, model or quantity needs revision?':
            'Give the reason, next step or supporting reference'}/></label>
        {updated&&<div className="facts" role="status">
          <p>A new update arrived. Review it before sending. Your message is still here.</p>
          <button type="button" onClick={()=>{setEditingRevision(t?.revision);if(t&&!options(t,visit).includes(change))setChange('')}}>
            Continue with latest update
          </button>
        </div>}
        {error&&<p role="alert">{error}</p>}
        {change==='Archive survey'&&<p className="facts">This survey leaves active reports. Its visit evidence, conversation, order and payment history stay available. You can restore it from Survey duplicates.</p>}
        <button className={change==='Archive survey'?'primary survey-remove':'primary'} disabled={busy||updated||!!t&&!change}>
          {busy?'Saving…':change==='Reply'?'Send message':['Archive survey','Restore survey'].includes(change)?reviewLabels[change]:t?'Send decision':'Assign work'} <ArrowRight size={17}/>
        </button>
      </form></details>}
      {notice&&<button type="button" disabled={busy} onClick={close}>Done</button>}
    </div>
  </dialog>
}
