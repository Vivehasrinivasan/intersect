import { useEffect, useRef, useState } from 'react'
import { ChevronRight, MessagesSquare, Store } from 'lucide-react'
import { type Correction, type Pack, type Reply, type Shop, type Thread, type VisitEntry, displayDate, localDay, visits } from '../../shared/models'
import type { Field } from '../../shared/sync'
import { Sheet } from '../../shared/Sheet'
import { ReviewQuestions } from '../visits/ReviewQuestions'

const isConversation = (t:Thread) => !['Cover','Cover request'].includes(t.category)
export function active(t:Thread, rep:string) {
  return t.rep === rep && t.action_for === 'BDM' && isConversation(t)
}

const responseLabels:Record<string,string> = {
  Reply:'Send a message', Resolve:'Complete follow-up', Confirm:'Confirm resolution', Correct:'Send requested response',
  Start:'Mark in progress', Acknowledge:'Acknowledge receipt', Reopen:'Ask to reopen',
}
const topic = (t:Thread)=>({Survey:'Survey edits',Review:'Visit evidence',Promise:'Visit follow-up',Master:'Outlet details'}[t.category]||t.category)

function choices(t:Thread, rep:string) {
  if(t.category==='Survey')return t.correction_kind?['Correct','Reply']:['Reply']
  if (['Resolved','Confirmed','Cancelled'].includes(t.state)) {
    return [...(t.confirmation_for === 'BDM' && t.revision > 0 ? ['Confirm'] : []), 'Reply', 'Reopen']
  }
  if (!active(t,rep)) return ['Reply','Dispute']
  if (t.request) return ['Correct','Reply',...(['Returned','Disputed'].includes(t.state) ? ['Acknowledge'] : []),'Dispute']
  return ['Resolve','Reply',...(t.state !== 'In progress' ? ['Start'] : []),
    ...(['Requested','Reopened'].includes(t.state) ? ['Acknowledge'] : []),'Dispute']
}

function seed(kind:Correction['kind'], source:VisitEntry):Correction {
  const v = source.data
  if (kind === 'order') return {kind,order:v.order,quantity:v.quantity}
  if (kind === 'collection') return {kind,amount:v.amount,reference:v.reference}
  return {kind,review:v.review,blocker:v.blocker,review_previous:v.review_previous || null,
    review_current:v.review_current || null,questions:v.questions || []}
}

function CorrectionFields({value,change,source}:{
  value:Correction; change:(value:Correction)=>void; source:VisitEntry
}) {
  if (value.kind === 'order') return <div className="box fields">
    <label>Model or order details<input required maxLength={500} value={value.order}
      onChange={e=>change({...value,order:e.target.value})}/></label>
    <label>Quantity<input required type="number" min="1" max="9999" value={value.quantity || ''}
      onChange={e=>change({...value,quantity:e.target.valueAsNumber || 0})}/></label>
  </div>
  if (value.kind === 'collection') return <div className="box fields">
    <label>Amount (₹)<input required type="number" min="1" max="999999999" value={value.amount || ''}
      onChange={e=>change({...value,amount:e.target.valueAsNumber || 0})}/></label>
    <label>Reference or payment details<input required maxLength={500} value={value.reference}
      onChange={e=>change({...value,reference:e.target.value})}/></label>
  </div>
  const visitDay = localDay(source.data.started)
  return <div className="box fields">
    <label>Purchase comparison<textarea required maxLength={500} rows={3} value={value.review}
      onChange={e=>change({...value,review:e.target.value})}/></label>
    <div className="split">
      <label>Previous period date<input type="date" required={!!value.review_current} max={visitDay}
        value={value.review_previous || ''} onChange={e=>change({...value,review_previous:e.target.value || null})}/></label>
      <label>Current period date<input type="date" required={!!value.review_previous} max={visitDay}
        value={value.review_current || ''} onChange={e=>change({...value,review_current:e.target.value || null})}/></label>
    </div>
    <label>Blocker<input required maxLength={500} value={value.blocker}
      onChange={e=>change({...value,blocker:e.target.value})}/></label>
    <ReviewQuestions items={value.questions} change={questions=>change({...value,questions})}/>
  </div>
}

function Conversation({t,pack,field,shop,source,close,open}:{
  t:Thread; pack:Pack; field:Field; shop?:Shop; source?:VisitEntry; close:()=>void; open:(s:Shop)=>void
}) {
  const responses = source?.result.cancelled || (source?.survey_archived&&t.correction_kind==='report')?
    ['Reply'] : choices(t,pack.rep.code)
  const [revision, setRevision] = useState(t.revision)
  const [response, setResponse] = useState(responses[0])
  const [note, setNote] = useState('')
  const [edited, setEdited] = useState<Correction>()
  const [busy,setBusy] = useState(false)
  const [error, setError] = useState('')
  const answer=useRef<HTMLSelectElement>(null)
  const pending = pack.events.find(e=>e.data.kind === 'reply' && e.data.thread === t.thread)
  const changed = revision !== t.revision
  const task = active(t,pack.rep.code)
  const required = t.correction_kind
  const optional = t.category === 'Review' && t.request === 'Return' && source &&
    ['Owner','Staff'].includes(source.data.outcome) && !source.result.cancelled && !source.survey_archived
  const correction = response === 'Correct' ? (source && required
    ? edited?.kind === required ? edited : seed(required,source)
    : optional && edited?.kind === 'report' ? edited : undefined) : undefined
  const latest = [...t.messages].reverse().find(m=>m.change===t.request)

  function hydrate(value:Reply|string|undefined) {
    if (!value) return
    if (typeof value === 'string') { setNote(value); return }
    setNote(value.note)
    setEdited(value.correction)
    if (responses.includes(value.change)) setResponse(value.change)
  }
  useEffect(()=>{
    let current=true
    field.restoreReply(t.thread).then(value=>{if(current)hydrate(value)}).catch(()=>{
      if(current)setError('Could not read the saved response.')
    })
    return ()=>{current=false}
  },[t.thread])
  useEffect(()=>{
    if (revision !== t.revision && !note && !edited && !pending) {
      setRevision(t.revision)
      setResponse(responses[0])
    }
  },[t.revision,revision,note,edited,pending])

  const prompt = response === 'Correct' ?
    required === 'report' ? 'Summarize what changed in the survey.' :
    required === 'order' ? 'Explain how you confirmed the order details.' :
    required === 'collection' ? 'Explain how you confirmed the amount or reference.' :
    t.request === 'Request pin correction' ? 'Share the correct address, landmark or how the pin can be verified.' :
    'Answer the manager’s request and include the supporting details.' :
    response === 'Resolve' ? 'Describe what you did and the outcome.' :
    response === 'Dispute' ? 'Explain what you disagree with.' :
    response === 'Reopen' ? 'Explain why this needs another decision.' : 'Write a message.'

  return <Sheet title={shop?.name || t.outlet_name || 'Outlet name unavailable'}
    subtitle={[topic(t),shop?.territory || t.outlet_territory,t.archived?'Archived':t.edit_requested?'Edit requested':t.state].filter(Boolean).join(' · ')} close={close}>
    <div className="fields field-conversation">
      {source && <p className="conversation-context">{source.data.outcome} · {displayDate(source.data.started)}
        {t.category==='Order'?' · '+source.data.quantity+' × '+source.data.order:
          t.category==='Collection'?' · '+source.data.payment+' · ₹'+source.data.amount.toLocaleString('en-IN'):
          t.category==='Promise'&&source.data.action?' · '+source.data.action:''}</p>}
      {t.due && <strong>Due {displayDate(t.due)}</strong>}
      {t.messages.length>2&&!pending&&<button type="button" className="link conversation-jump"
        onClick={()=>answer.current?.focus()}>Go to response</button>}
      <section className="field-messages" aria-label="Conversation history">
      {t.messages.map((m,i)=><article key={i} className={m.actor==='Manager'?'box conversation-manager':'box conversation-bdm'}>
        <strong>{m.actor_name || (m.actor==='Manager'?'Manager':'BDM')} · {m.change}</strong>
        <p>{m.note}</p>
        <small>{new Date(m.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</small>
      </article>)}
      </section>
      {task && latest && <p className="conversation-context"><strong>Next step</strong>
        <br/>{required==='report'?'Revise the survey below and resubmit it to the manager.':'Send the requested response below.'}</p>}
      {task && shop && <button onClick={()=>{close();open(shop)}}>Open outlet</button>}
      {pending ? <div className="box fields" role="status">
        {pending.syncIssue ? <><strong>Response needs attention</strong><p>{pending.syncIssue}</p>
          <button onClick={async()=>{
            try {
              hydrate(await field.restoreReply(t.thread,true))
              setRevision(t.revision)
              setError('')
            } catch {setError('Could not retrieve the response saved on this device.')}
          }}>Edit saved response</button></> : <p>Response saved on this device. It will send when sync is available.</p>}
      </div> :
      <form className="fields conversation-composer" onSubmit={async e=>{
        e.preventDefault()
        if (busy || changed || !responses.includes(response)) return
        const text = note.trim() || (response==='Acknowledge'?'Acknowledged.':response==='Confirm'?'Confirmed.':'')
        if (!text) return setError('Add the requested details.')
        if (response === 'Correct' && required && !correction) return setError('Sync to download the original report first.')
        if (correction?.kind === 'report' && correction.review_previous && correction.review_current &&
          correction.review_previous >= correction.review_current) return setError('The previous date must be before the current date.')
        setBusy(true)
        try {
          await field.submit({kind:'reply',thread:t.thread,revision,change:response,note:text,...(correction?{correction}:{})})
          setNote('')
          setEdited(undefined)
          setError('')
        } catch (err) {setError((err as Error).message)}
        finally {setBusy(false)}
      }}>
        <label>Response<select ref={answer} value={response} onChange={e=>{setResponse(e.target.value);setError('')}}>
          {!responses.includes(response) && <option value={response} disabled>Choose a response</option>}
          {responses.map(action=><option key={action} value={action}>
            {action==='Correct'&&required==='report'?'Revise and resubmit report':
              action==='Correct'&&required==='order'?'Correct order':
              action==='Correct'&&required==='collection'?'Correct collection':
              responseLabels[action] || action}
          </option>)}
        </select></label>
        {response === 'Correct' && optional && !correction && source &&
          <button type="button" onClick={()=>setEdited(seed('report',source))}>Revise survey as well</button>}
        {source && correction && <CorrectionFields value={correction} change={setEdited} source={source}/>}
        <label>{['Acknowledge','Confirm'].includes(response)?'Note (optional)':'Message to manager'}
          <textarea name="note" maxLength={500} rows={3} required={!['Acknowledge','Confirm'].includes(response)}
            value={note} onChange={e=>setNote(e.target.value)} placeholder={prompt}/>
        </label>
        {task && response === 'Reply' && <small>A message leaves the requested action open.</small>}
        {changed ? <div className="box fields" role="status">
          <p>A new update arrived. Read it before sending. Your draft is still here.</p>
          <button type="button" onClick={()=>{setRevision(t.revision);if(!responses.includes(response))setResponse(responses[0])}}>
            Continue with latest update
          </button>
        </div> : <button className="primary" disabled={busy || !responses.includes(response)}>
          {busy?'Saving…':response==='Correct'&&correction?'Send revision':'Send response'}
        </button>}
      </form>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Sheet>
}

export function ManagerInbox({pack,field,open,selection,select}:{
  pack:Pack;field:Field;open:(s:Shop)=>void;selection:string;select:(key:string)=>void
}) {
  const [query,setQuery]=useState('')
  const [tasksOnly,setTasksOnly]=useState(false)
  const rows = (pack.threads || []).filter(isConversation).sort((a,b)=>
    Number(active(b,pack.rep.code))-Number(active(a,pack.rep.code)) ||
    (b.messages.at(-1)?.at || b.opened || '').localeCompare(a.messages.at(-1)?.at || a.opened || ''))
  const find = (t:Thread)=>pack.shops.find(shop=>shop.code===t.code)
  const t = rows.find(item=>item.thread===selection)
  const groups=new Map<string,Thread[]>()
  for(const item of rows){
    const shop=find(item)
    if(tasksOnly&&!active(item,pack.rep.code))continue
    if(query.trim()&&![shop?.name||item.outlet_name,shop?.territory||item.outlet_territory,topic(item)]
          .some(value=>value?.toLowerCase().includes(query.trim().toLowerCase())))continue
    const group=groups.get(item.code)||[]
    group.push(item)
    groups.set(item.code,group)
  }
  if (!rows.length && !pack.managerIssue) return null
  return <section className="card directory managerInbox">
    <div className="inbox-heading"><h3><MessagesSquare/>Manager inbox</h3>
      <input type="search" aria-label="Search conversations" placeholder="Find an outlet or topic" value={query}
        onChange={e=>setQuery(e.target.value)}/>
      <div className="cover-switch" aria-label="Conversation filter">
        <button type="button" aria-pressed={!tasksOnly} onClick={()=>setTasksOnly(false)}>All conversations</button>
        <button type="button" aria-pressed={tasksOnly} onClick={()=>setTasksOnly(true)}>Needs my response</button>
      </div>
    </div>
    {pack.managerIssue && <p className="conversation-context" role="status">Manager inbox unavailable. Previously synced conversations are still shown.</p>}
    {!groups.size&&<p className="conversation-context">No conversations match this view.</p>}
    {[...groups.values()].map(group=>{
      const first=group[0], shop=find(first)
      const activeCount=group.filter(item=>active(item,pack.rep.code)).length
      return <details className="inbox-outlet" key={first.code} open={groups.size===1||!!query.trim()||undefined}>
        <summary><Store size={19}/><span><strong>{shop?.name || first.outlet_name || 'Outlet name unavailable'}</strong>
          <small>{[shop?.territory||first.outlet_territory,shop?.type].filter(Boolean).join(' · ')}</small></span>
          <small>{activeCount?activeCount+' need a response':group.length+' '+(group.length===1?'conversation':'conversations')}</small>
        </summary>
        {group.map(item=>{
      const task = active(item,pack.rep.code)
      const waiting = pack.events.find(e=>e.data.kind==='reply' && e.data.thread===item.thread)
      const status = waiting?.syncIssue ? 'Response needs attention' : waiting ? 'Pending sync' :
        item.archived?'Archived':item.edit_requested?'Edit requested':
        task ? 'Needs your response' : item.action_for==='Manager' ? 'With manager' : item.state
      return <button className="call" key={item.thread} onClick={()=>select(item.thread)}>
        <span className="grow"><strong>{topic(item)}</strong>
          <small>{item.messages.at(-1)?.note || 'Open conversation'}{item.due ? ' · Due '+displayDate(item.due):
            item.opened ? ' · '+displayDate(item.opened):''}</small>
        </span>
        <span className={task?'badge lilac':'conversation-state'}>{status}</span><ChevronRight/>
      </button>
        })}
      </details>
    })}
    {t && <Conversation key={selection} t={t} pack={pack} field={field} shop={find(t)}
      source={visits(pack).find(e=>e.id===t.visit)} close={()=>select('')} open={open}/>}
  </section>
}
