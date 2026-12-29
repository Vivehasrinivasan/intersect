import { useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { displayDate, localDay, visits, type Pack } from '../../shared/models'
import type { Field } from '../../shared/sync'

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
  const list = days[date]
  const from = Object.keys(days).find((d) => days[d].includes(code))
  const shops = new Map(pack.shops.map((s) => [s.code, s]))
  function reorder(index: number, offset: number) {
    const items = [...list]
    items.splice(index + offset, 0, ...items.splice(index, 1))
    setDays({ ...days, [date]: items })
  }
  function add() {
    const changed = { ...days }
    if (from) changed[from] = days[from].filter((c) => c !== code)
    changed[date] = [...changed[date], code]
    setDays(changed)
    setCode('')
  }
  return (
    <form
      className="fields"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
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
      <label>
        Add or move a stop
        <select value={code} onChange={(e) => setCode(e.target.value)}>
          <option value="">Choose an outlet</option>
          {pack.shops
            .filter((s) => s.eligible)
            .map((s) => (
              <option value={s.code} key={s.code}>
                {s.name} · {s.code}
              </option>
            ))}
        </select>
      </label>
      {code && (
        <button
          type="button"
          disabled={
            from === date ||
            (!!from && (from < pack.today || (from === pack.today && locked.has(code))))
          }
          onClick={add}
        >
          {from === date
            ? 'Already on this beat'
            : from
              ? 'Move from ' + displayDate(from)
              : 'Add to beat'}
        </button>
      )}
      <small>
        {list.length} stops · ~{list.length * 20} min at counters, plus travel{' '}
        {list.length > pack.capacity ? '· Over daily target' : ''}
      </small>
      {list.map((c, i) => (
        <div className="row edit" key={c}>
          <strong>
            {i + 1}. {shops.get(c)?.name}
            <input
              type="time"
              disabled={date === pack.today && locked.has(c)}
              aria-label={'Appointment ' + c}
              value={appointments[c] || ''}
              onChange={(e) => {
                const next = { ...appointments }
                if (e.target.value) next[c] = e.target.value
                else delete next[c]
                setAppointments(next)
              }}
            />
          </strong>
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
      ))}
      <input
        required
        maxLength={500}
        placeholder="Reason for schedule change"
        aria-label="Reason for change"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <button
        className="primary"
        disabled={
          busy ||
          !reason.trim() ||
          (JSON.stringify(pack.days) === JSON.stringify(days) &&
            JSON.stringify(pack.appointments) === JSON.stringify(appointments) &&
            JSON.stringify(pack.shifts) === JSON.stringify(shifts))
        }
      >
        Save beat
      </button>
    </form>
  )
}
