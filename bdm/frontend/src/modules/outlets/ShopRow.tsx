import { Check, ChevronRight, Store } from 'lucide-react'
import { comparison, coverDays, displayDate, type Shop, type VisitEntry } from '../../shared/models'

function Reason({ s }: { s: Shop }) {
  const tone = s.recovery ? 'amber' : s.gap ? 'rose' : s.current ? 'green' : 'lilac'
  return <span className={'badge ' + tone}>{s.reason}</span>
}
export function ShopRow({
  shop: s,
  open,
  num,
  entry,
  time,
}: {
  shop: Shop
  open: () => void
  num?: number
  entry?: VisitEntry
  time?: string
}) {
  const { current, delta } = comparison(s)
  const resultTone = entry && (['Owner','Staff'].includes(entry.data.outcome) ? 'green' : 'amber')
  return (
    <button className="shopRow" onClick={open}>
      {num ? (
        <span className={'number ' + (entry ? 'checked' : '')}>{entry ? <Check /> : num}</span>
      ) : (
        <span className="tile">
          <Store />
        </span>
      )}
      <span className="grow">
        <strong>{s.name}</strong>
        <small>
          {time && time + ' · '}
          {s.type}{s.territory&&` · ${s.territory}`}{s.cover&&coverDays(s)[0]&&` · ${displayDate(coverDays(s)[0])}`}
        </small>
      </span>
      {entry ? <span className={'badge '+resultTone}>{entry.data.outcome}</span> : <Reason s={s} />}
      <span className="value">
        {current ? current.units + ' units' : 'No billing row'}
        <small>
          {delta === null ? 'No comparison' : (delta > 0 ? '+' : '') + delta + ' vs prior'}
        </small>
      </span>
      <ChevronRight size={17} />
    </button>
  )
}
