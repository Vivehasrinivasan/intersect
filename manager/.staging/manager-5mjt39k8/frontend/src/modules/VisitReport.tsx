import {chat, dateLabel, money, physical, stamp, type Overview, type Visit} from '../shared'
import {EvidenceReview} from './EvidenceReview'

const visitTime=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',timeStyle:'short'})

export function VisitReport({visit,overview,checkEvidence}:{visit:Visit;overview:Overview;checkEvidence:()=>void}){
  const data=visit.data
  const evidence=visit.evidence
  const visitor=overview.reps.find(rep=>rep.code===visit.rep)
  const conversation=chat(visit)
  const outcome=conversation?`Spoke to ${data.outcome.toLowerCase()}`:data.outcome

  return <section className="visit-report" aria-label="Visit report">
    <div className="report-heading">
      <h3>Visit report</h3>
      {visit.survey_archived&&<span className="survey-alert">Survey archived</span>}
      {visit.survey_repeat&&<span className="survey-alert">
        {visit.survey_match?'Matching same-day answers':'Repeat survey this month'} · {visit.survey_repeat} submissions
      </span>}
      <strong>{outcome} · {visitor?.name||'Former BDM'}{visitor?.territory&&` · ${visitor.territory}`}{visit.cover&&' · Temporary cover'}</strong>
      <p>{dateLabel(visit.day)} · {visitTime.format(new Date(data.started))} to {visitTime.format(new Date(data.finished))} IST</p>
      <small>Synced {stamp(visit.at)} IST</small>
      {visit.amended_at&&<small>Corrected in follow-up {stamp(visit.amended_at)} IST</small>}
    </div>
    {conversation&&<>
      <section className="report-section">
        <h4>Purchase comparison</h4>
        {data.review_previous&&data.review_current?<dl className="report-periods">
          <div><dt>Previous period</dt><dd>{dateLabel(data.review_previous)}</dd></div>
          <div><dt>Current period</dt><dd>{dateLabel(data.review_current)}</dd></div>
        </dl>:<small>Comparison dates were not recorded for this visit.</small>}
        <p className="report-note">{data.review||'No purchase note recorded.'}</p>
      </section>
      <section className="report-section">
        <h4>What held the shop back</h4>
        <p className="report-note">{data.blocker||'No blocker recorded.'}</p>
        {visit.notes_updated&&<small>Notes revised {stamp(visit.notes_updated)} IST</small>}
      </section>
      {data.questions?.map((item,i)=><section className="report-section" key={i}>
        <h4>{item.question}</h4><p className="report-note">{item.answer}</p>
      </section>)}
    </>}
    <section className="report-section">
      <h4>{conversation?'Agreed support and follow-up':'Next step'}</h4>
      <p className="report-note">{data.action||'No follow-up recorded.'}</p>
      {data.action&&<small>Assigned to {data.assignee}{data.due&&` · Due ${dateLabel(data.due)}`}</small>}
    </section>
    {conversation&&<>
      <section className="report-section">
        <h4>Collection</h4>
        <p>{data.payment==='None'?'No payment recorded':data.payment}
          {data.amount>0&&` · ${money(data.amount)}`}</p>
        {data.reference&&<p className="report-note">{data.reference}</p>}
      </section>
      <section className="report-section">
        <h4>Next order</h4>
        <p className="report-note">{data.quantity>0?`${data.quantity} × ${data.order} requested`:
          data.no_order?`No order · ${data.no_order}`:'No order recorded'}</p>
      </section>
      <section className="report-section">
        <h4>Retailer recap</h4>
        <p>{data.recap} · Recorded by the BDM</p>
      </section>
    </>}
    <section className="report-section">
      <h4>Visit evidence</h4>
      <p>{visit.day===overview.day&&(visitor?.planned.includes(data.code)?'Planned · ':'Unplanned · ')}{evidence.status}
        {visit.accepted&&' · Manager accepted'}</p>
      {!!visit.flags.length&&<p className="warn">{visit.flags.join(' · ')}</p>}
      {physical(visit)&&<>
        <p>GPS assessment · {evidence.proximity||'Unavailable'}
          {evidence.metres!=null&&` · ${Math.round(evidence.metres)} m from outlet pin`}</p>
        <p>Device reading · {visit.captured?`Captured ${stamp(visit.captured)} IST`:'No capture time recorded'}
          {visit.accuracy!=null&&` · ±${Math.round(visit.accuracy)} m reported accuracy`}</p>
        {evidence.ambiguous&&<p>Nearby or shared outlet pins make the counter uncertain.</p>}
        <p>Shop card · {evidence.card||'Unavailable'}</p>
        {data.exception&&<div className="gps-explanation"><strong>BDM explanation</strong>
          <p className="report-note">{data.exception}</p></div>}
        <EvidenceReview key={visit.rep+':'+visit.id} visit={visit} continueReview={checkEvidence}/>
      </>}
      {!physical(visit)&&data.exception&&<p className="report-note">{data.exception}</p>}
    </section>
  </section>
}
