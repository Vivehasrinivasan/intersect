import { ArrowUpRight, Navigation, Phone, Store } from 'lucide-react'
import {
  comparison,
  directions,
  displayDate,
  money,
  periodName,
  tasks,
  visits,
  type Pack,
  type Shop,
} from '../../shared/models'

export function Detail({
  shop: s,
  pack,
  start,
  plan,
}: {
  shop: Shop
  pack: Pack
  start: (call?: boolean) => void
  plan: () => void
}) {
  const { current, prior, prev } = comparison(s)
  const months = Array.from({ length: 6 }, (_, i) => {
    const day = new Date(s.period + '-01')
    day.setUTCMonth(day.getUTCMonth() - 5 + i)
    return day.toISOString().slice(0, 7)
  })
  const max = Math.max(1, ...months.map((m) => s.billing[m]?.units || 0))
  const last = visits(pack).filter((e) => e.data.code === s.code)
  return (
    <div className="fields">
      <div className="row">
        <Store />
        <div>
          <strong>{s.type}</strong>
          <small>
            {s.owner} · {pack.rep.territory}
          </small>
        </div>
      </div>
      <div className="split">
        {s.phone ? (
          <a className="button" href={'tel:+91' + s.phone}>
            <Phone />
            Call owner
          </a>
        ) : (
          <small>Phone needs review</small>
        )}
        {s.pin ? (
          <a className="button" href={directions(s)} target="_blank" rel="noreferrer">
            <Navigation />
            Navigate
          </a>
        ) : (
          <small>Pin unavailable</small>
        )}
      </div>
      <div className="box">
        <strong>
          {s.reason} · {s.score.toFixed(1)} / 100
        </strong>
        <p>
          {s.gap > 0 ? money(s.gap) + ' below the prior three-month average. ' : ''}
          {s.age === null
            ? 'No visit history.'
            : s.age + ' days since last supported or legacy visit.'}
        </p>
        <small>
          Value {Math.round(s.current_rank * 45)}/45 · Decline {Math.round(s.gap_rank * 40)}/40 ·
          Recency {Math.round(15 * Math.min(1, (s.age ?? 30) / 30))}/15
        </small>
      </div>
      <strong>Billing history · units</strong>
      <div className="bars">
        {months.map((m) => (
          <div key={m}>
            <b>{s.billing[m]?.units ?? '–'}</b>
            <i style={{ height: ((s.billing[m]?.units || 0) / max) * 86 + 2 }} />
            {periodName(m)}
          </div>
        ))}
      </div>
      <div className="split">
        {[prior, current].map((b, i) => (
          <div key={i}>
            <small>{[prev, s.period][i]}</small>
            <strong>{b ? money(b.value) : 'No invoice row'}</strong>
          </div>
        ))}
      </div>
      <small>Account · {s.status || 'unknown'} · Balance unavailable</small>
      {pack.threads?.filter(t => t.code === s.code).map(t => (
        <div className="box" key={t.thread}>
          <strong>{t.category} · {t.state}</strong>
          <p>{t.messages.at(-1)?.note}</p>
          <small>{t.due} · See Follow-ups for history</small>
        </div>
      ))}
      {tasks(pack)
        .filter((e) => e.data.code === s.code)
        .map((e) => (
          <div key={e.id} className="box">
            {e.data.action}
            <small>
              {e.data.assignee} · {e.data.due}
            </small>
          </div>
        ))}
      <div className="split">
        <button onClick={plan} disabled={!s.eligible}>
          Schedule
        </button>
        <button onClick={() => start(true)}>Log call</button>
      </div>
      <button className="primary" onClick={() => start()}>
        Start visit <ArrowUpRight />
      </button>
      <h3>Visit history</h3>
      {last.map((e) => (
        <div className="log" key={e.id}>
          <strong>
            {displayDate(e.data.started)} · {e.data.outcome}
          </strong>
          <small>
            {e.result.status} · {e.data.blocker || e.data.action}
          </small>
        </div>
      ))}
      {s.history.map((h, i) => (
        <div className="log" key={i}>
          <strong>
            {displayDate(h.day)} · {h.purpose || 'Visit'}
          </strong>
          <small>Legacy report · {h.note || 'No remarks'}</small>
        </div>
      ))}
      {!last.length && !s.history.length && <small>No visits recorded</small>}
    </div>
  )
}
