import type { SurveyAnswer } from '../../shared/models'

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
