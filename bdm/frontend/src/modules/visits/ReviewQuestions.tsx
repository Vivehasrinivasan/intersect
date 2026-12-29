import { useState } from 'react'
import type { SurveyAnswer, VisitEntry, VisitNote } from '../../shared/models'

export function ReviewQuestions({items, change}: {items: SurveyAnswer[]; change: (value: SurveyAnswer[]) => void}) {
  function edit(index: number, patch: Partial<SurveyAnswer>) {
    change(items.map((item, i) => i === index ? {...item, ...patch} : item))
  }
  return <div className="fields">
    {items.map((item, index) => <div className="box fields" key={index}>
      <label>Additional question <input required maxLength={500} value={item.question}
        onChange={e => edit(index, {question: e.target.value})} /></label>
      <label>Answer <textarea required maxLength={500} value={item.answer}
        onChange={e => edit(index, {answer: e.target.value})} /></label>
      <button type="button" onClick={() => change(items.filter((_, i) => i !== index))}>Remove question</button>
    </div>)}
    {items.length < 5 && <button type="button" onClick={() => change([...items, {question:'',answer:''}])}>Add a question</button>}
  </div>
}

export function EditReview({entry, save}: {entry: VisitEntry; save: (note: VisitNote) => Promise<void>}) {
  const [review, setReview] = useState(entry.data.review)
  const [blocker, setBlocker] = useState(entry.data.blocker)
  const [questions, setQuestions] = useState(entry.data.questions || [])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  return <details>
    <summary>Edit review notes</summary>
    <form className="fields purchase-comparison" onSubmit={async e => {
      e.preventDefault()
      if (!review.trim() || !blocker.trim() || questions.some(q => !q.question.trim() || !q.answer.trim())) {
        setStatus('Complete the review, blocker and any added questions.'); return
      }
      setBusy(true)
      try {
        await save({kind:'visit_note',visit:entry.id,review,blocker,questions})
        setStatus('Revision saved. Check Sync status for delivery.')
      } catch {
        setStatus('Unable to save this revision. Keep this page open and retry.')
      } finally { setBusy(false) }
    }}>
      <label>Purchase review <textarea required maxLength={500} rows={3} value={review} onChange={e=>setReview(e.target.value)}/></label>
      <label>Blocker <input required maxLength={500} value={blocker} onChange={e=>setBlocker(e.target.value)}/></label>
      <ReviewQuestions items={questions} change={setQuestions}/>
      <button disabled={busy}>Save revised notes</button>
      {status&&<p role="status">{status}</p>}
    </form>
  </details>
}
