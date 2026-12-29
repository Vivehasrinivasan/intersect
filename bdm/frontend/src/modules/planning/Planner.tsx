import { useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { displayDate, localDay, visits, type Pack, type Shop } from '../../shared/models'
import type { Field } from '../../shared/sync'

function kilometres(a: NonNullable<Shop['pin']>, b: NonNullable<Shop['pin']>) {
  const radians = Math.PI / 180
  const h = Math.sin((a[0]-b[0])*radians/2)**2 +
    Math.cos(a[0]*radians)*Math.cos(b[0]*radians)*Math.sin((a[1]-b[1])*radians/2)**2
  return 12742 * Math.asin(Math.sqrt(Math.min(1,h)))
}

export function Planner({
  pack,
  day,
  field,
  initial,
  done,
}: {
  pack: Pack
  day: string
  field: Field
  initial?: string
  done: () => void
}) {
  const [days, setDays] = useState(pack.days)
  const [appointments, setAppointments] = useState(pack.appointments)
  const [revision] = useState(pack.revision)
  const locked = new Set(
    visits(pack)
      .filter(
        (e) =>
          !['Call', 'Cover request'].includes(e.data.outcome) &&
          localDay(e.data.started) === pack.today,
      )
      .map((e) => e.data.code),
  )
  const [date, setDate] = useState(day)
  const [shifts, setShifts] = useState(pack.shifts)
  const shift = shifts[date] || {
    start: '09:00',
    end: '18:00',
    breakMinutes: 45,
    origin: '',
    destination: '',
  }
  const updateShift = (patch: Partial<typeof shift>) =>
    setShifts({ ...shifts, [date]: { ...shift, ...patch } })
  const [code, setCode] = useState(initial || '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = JSON.stringify(pack.days) !== JSON.stringify(days) ||
    JSON.stringify(pack.appointments) !== JSON.stringify(appointments) ||
    JSON.stringify(pack.shifts) !== JSON.stringify(shifts)
  const list = days[date]
  const fromDay = (id:string) => Object.keys(days).find(d=>days[d].includes(id))
  const from = fromDay(code)
  const shops = new Map(pack.shops.map((s) => [s.code, s]))
  const delegatedInMonth = new Set(
    pack.threads
      ?.filter(
        (t) =>
          t.category === 'Cover' &&
          t.owner === pack.rep.code &&
          t.state !== 'Cancelled' &&
          t.due.slice(0, 7) === date.slice(0, 7),
      )
      .map((t) => t.code),
  )
  const anchor = [...list].reverse().map(id=>shops.get(id)).find(s=>s?.pin) ||
    visits(pack).filter(e=>localDay(e.data.started)===date && !['Skipped','Call','Cover request'].includes(e.data.outcome))
      .map(e=>shops.get(e.data.code)).find(s=>s?.pin)
  const canAdd = (id:string, original=fromDay(id)) => original !== date && !delegatedInMonth.has(id) &&
    !(date===pack.today && locked.has(id)) && !(original && (original < pack.today || (original===pack.today && locked.has(id))))
  const suggestions = pack.shops.filter(s=>s.eligible && s.pin && canAdd(s.code)).map(shop=>({
    shop, distance: anchor?.pin && shop.pin ? kilometres(anchor.pin,shop.pin) : null,
  })).filter(x=>x.distance===null || x.distance<=10)
    .sort((a,b)=>b.shop.score-a.shop.score||(a.distance??0)-(b.distance??0)||a.shop.code.localeCompare(b.shop.code))
  function reorder(index: number, offset: number) {
    const items = [...list]
    items.splice(index + offset, 0, ...items.splice(index, 1))
    setDays({ ...days, [date]: items })
  }
  function add(id:string) {
    const original = fromDay(id)
    if (!canAdd(id, original)) return
    const changed = { ...days }
    if (original) changed[original] = days[original].filter((c) => c !== id)
    changed[date] = [...changed[date], id]
    setDays(changed)
    setCode('')
  }
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
          await field.submit({
            kind: 'beat',
            days,
            appointments,
            shifts,
            reason,
            week: pack.week,
            revision,
          })
          done()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save this beat. Try again.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <label>
        Day
        <select value={date} onChange={(e) => setDate(e.target.value)}>
          {Object.keys(days).map((d) => (
            <option value={d} key={d} disabled={d < pack.today}>
              {displayDate(d, { weekday: 'long', day: 'numeric', month: 'short' })} ·{' '}
              {days[d].length} stops
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Shift, breaks and travel</summary>
        <div className="fields">
          <div className="split">
            <label>
              Shift start
              <input
                type="time"
                required
                value={shift.start}
                onChange={(e) => updateShift({ start: e.target.value })}
              />
            </label>
            <label>
              Shift end
              <input
                type="time"
                required
                value={shift.end}
                onChange={(e) => updateShift({ end: e.target.value })}
              />
            </label>
          </div>
          <label>
            Break minutes
            <input
              type="number"
              min="0"
              max="600"
              value={shift.breakMinutes}
              onChange={(e) => updateShift({ breakMinutes: Number(e.target.value) })}
            />
          </label>
          <div className="split">
            <label>
              Starting point
              <input
                maxLength={500}
                value={shift.origin}
                onChange={(e) => updateShift({ origin: e.target.value })}
              />
            </label>
            <label>
              Return point
              <input
                maxLength={500}
                value={shift.destination}
                onChange={(e) => updateShift({ destination: e.target.value })}
              />
            </label>
          </div>
        </div>
      </details>
      <details open>
        <summary>{anchor ? 'Nearby outlets by priority' : 'Priority outlets in your territory'} ({suggestions.length})</summary>
        <div className="planner-suggestions" tabIndex={0} role="region" aria-label="Suggested outlets">
          <small>{anchor ? `Within 10 km straight-line of ${anchor.name}.` : 'Add a mapped stop to anchor nearby suggestions.'} Changes are applied when you save the beat.</small>
          {!suggestions.length&&<p>No eligible suggestions for this day.</p>}
          {suggestions.map(({shop,distance})=><div className="planner-suggestion" key={shop.code}>
            <div><strong>{shop.name}</strong><small>{shop.reason} · {Math.round(shop.score)}/100
              {distance!==null&&` · ${distance.toFixed(1)} km`}</small></div>
            <button type="button" onClick={()=>add(shop.code)}>{fromDay(shop.code)?`Move from ${displayDate(fromDay(shop.code)!)}`:'Add to beat'}</button>
          </div>)}
        </div>
      </details>
      <label>
        Add or move a stop
        <select value={code} onChange={(e) => setCode(e.target.value)}>
          <option value="">Choose an outlet</option>
          {pack.shops
            .filter((s) => s.eligible && !delegatedInMonth.has(s.code))
            .map((s) => (
              <option value={s.code} key={s.code}>
                {s.name} · {s.territory || pack.rep.territory}
              </option>
            ))}
        </select>
      </label>
      {code && (
        <button
          type="button"
          disabled={!canAdd(code, from)}
          onClick={()=>add(code)}
        >
          {from === date
            ? 'Already on this beat'
            : from
              ? 'Move from ' + displayDate(from)
              : 'Add to beat'}
        </button>
      )}
      <div className="planner-stops"><h3>Stops for this day</h3><small role="status">
        {list.length} stops · ~{list.length * 20} min at counters, plus travel{' '}
        {list.length > pack.capacity ? '· Over daily target' : ''}
      </small>
      {list.map((c, i) => (
        <div className="edit" key={c}>
          <div className="edit-stop">
            <strong>{i + 1}. {shops.get(c)?.name}</strong>
            <label>Appointment<input
              type="time"
              disabled={date === pack.today && locked.has(c)}
              aria-label={'Appointment for '+(shops.get(c)?.name||'outlet')}
              value={appointments[c] || ''}
              onChange={(e) => {
                const next = { ...appointments }
                if (e.target.value) next[c] = e.target.value
                else delete next[c]
                setAppointments(next)
              }}
            /></label>
          </div>
          <div className="edit-actions">
          <button type="button" aria-label="Move up" disabled={!i} onClick={() => reorder(i, -1)}>
            <ChevronUp />
          </button>
          <button
            type="button"
            aria-label="Move down"
            disabled={i === list.length - 1}
            onClick={() => reorder(i, 1)}
          >
            <ChevronDown />
          </button>
          <button
            type="button"
            aria-label="Remove stop"
            disabled={date === pack.today && locked.has(c)}
            onClick={() => {
              const next = { ...appointments }
              delete next[c]
              setAppointments(next)
              setDays({ ...days, [date]: list.filter((x) => x !== c) })
            }}
          >
            <X />
          </button>
          </div>
        </div>
      ))}
      </div>
      {!!pack.beat_history?.length&&<details><summary>Beat revision history</summary>
        <div className="report-table-wrap" tabIndex={0} role="region" aria-label="Beat revision history"><table className="billing-table revision-table">
          <thead><tr><th>Revision</th><th>Saved at</th><th>Reason</th><th>Previous stops</th><th>Revised stops</th></tr></thead>
          <tbody>{pack.beat_history.map(r=>{
            const names=(ids?:string[])=>ids===undefined?'Previous plan unavailable':ids.map(id=>shops.get(id)?.name||'Outlet name unavailable').join(' → ')||'No stops'
            return <tr key={r.revision}><td>{r.revision}</td><td>{displayDate(r.at,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</td>
              <td>{r.reason}</td><td>{names(r.before?.[date])}</td><td>{names(r.days[date])}</td></tr>
          })}</tbody>
        </table></div>
      </details>}
      <label>Reason for schedule change<input
        required
        maxLength={500}
        placeholder="Reason for schedule change"
        aria-label="Reason for change"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      /></label>
      {error&&<p role="alert">{error}</p>}
      {changed&&!reason.trim()&&<small>Add a reason to save the revised beat.</small>}
      {!list.length&&<small>This day has no stops.</small>}
      <button
        className="primary"
        disabled={busy||!reason.trim()||!changed}
      >
        {busy?'Saving beat…':'Save beat'}
      </button>
    </form>
  )
}
