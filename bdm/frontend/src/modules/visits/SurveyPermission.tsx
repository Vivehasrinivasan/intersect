import {useState} from 'react'
import type {Pack} from '../../shared/models'
import type {Field} from '../../shared/sync'

export function SurveyPermission({id,pack,field,open}:{
  id:string;pack:Pack;field:Field;open:(thread:string)=>void
}) {
  const [requesting,setRequesting]=useState(false)
  const [reason,setReason]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const key=pack.rep.code+':'+id+':Survey'
  const thread=pack.threads?.find(item=>item.thread===key)
  const permission=pack.threads?.find(item=>item.visit===id&&item.correction_kind==='report'&&item.action_for==='BDM')
  const queued=pack.events.find(event=>event.data.kind==='reply'&&event.data.thread===key)
  if (thread?.archived) return <p className="conversation-context">The manager removed this survey from active reports.</p>
  if (permission) return <button type="button" className="primary" onClick={()=>open(permission.thread)}>Edit survey</button>
  if (thread?.edit_requested || thread?.action_for==='Manager'||queued) return <div className="survey-permission">
    <span>{queued?.syncIssue?'Edit request needs attention':queued?'Edit request saved for sync':
      thread?.edit_requested?'Waiting for edit permission':'Revised survey with manager'}</span>
    {thread&&<button type="button" onClick={()=>open(key)}>Open conversation</button>}
  </div>
  return <div className="survey-permission">
    {!requesting?<><button type="button" onClick={()=>setRequesting(true)}>Request survey edit</button>
      {thread?.messages.findLast(message=>['Decline edit','Approve survey'].includes(message.change))?.change==='Decline edit'&&
        <small>Previous edit request declined.</small>}
      {thread&&<button type="button" onClick={()=>open(key)}>Open survey conversation</button>}</>:
    <form className="fields" onSubmit={async e=>{
      e.preventDefault()
      if(busy||!reason.trim())return
      setBusy(true);setError('')
      try{
        await field.submit({kind:'reply',thread:key,revision:thread?.revision||0,change:'Request edit',note:reason.trim()})
        setRequesting(false);setReason('')
      }catch(err){setError((err as Error).message)}
      finally{setBusy(false)}
    }}>
      <label>What needs changing?<textarea maxLength={500} required rows={3} value={reason}
        onChange={e=>setReason(e.target.value)}/></label>
      {error&&<p role="alert">{error}</p>}
      <div className="heading-actions">
        <button className="primary" disabled={busy||!reason.trim()}>Send edit request</button>
        <button type="button" disabled={busy} onClick={()=>setRequesting(false)}>Cancel</button>
      </div>
    </form>}
  </div>
}
