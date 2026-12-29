import { displayDate, money, type Shop } from '../../shared/models'

export function billingMonths(period:string) {
  return Array.from({length:6}, (_,i)=>{
    const day = new Date(period + '-01')
    day.setUTCMonth(day.getUTCMonth() - 5 + i)
    return day.toISOString().slice(0,7)
  })
}

export function BillingTable({shop}: {shop:Shop}) {
  return <table className="billing-table">
    <thead><tr><th scope="col">Month</th><th scope="col">Units</th><th scope="col">Billed</th></tr></thead>
    <tbody>{billingMonths(shop.period).map(m=><tr key={m}><th scope="row">{displayDate(m+'-01',{month:'short',year:'numeric'})}</th>
      <td>{shop.billing[m]?.units ?? '—'}</td><td>{shop.billing[m] ? money(shop.billing[m].value) : 'No invoice row'}</td>
    </tr>)}</tbody>
  </table>
}
