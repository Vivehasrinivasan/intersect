import {useEffect, useRef, useState} from 'react'
import {MapPin, Radio, X} from 'lucide-react'
import {api, stamp} from '../shared'
import {LocationPlot, metres} from './EvidenceReview'

type Point = [number, number]
type CheckIn = {
  rep:string; name:string; territory:string; shop:string; code:string; cover:boolean
  identity:'Shop card'|'Shop number'
  fix:{lat:number; lng:number; accuracy:number; captured:string}
  pin:Point|null; radius_m:number; expires:string
  location_status:'Within radius'|'GPS uncertain'|'Outside radius'|'Missing pin'
  comparison:{distance_m:number; nearest_m:number; farthest_m:number}|null
}

function CheckInDetails({checkIn, close}:{checkIn:CheckIn|undefined; close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, expand] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  const point = (lat:number, lng:number) => [lat,lng].map(n=>n.toFixed(6)).join(', ')
  return <dialog ref={dialog} className="live-dialog" aria-labelledby="live-check-in-title"
    onClose={close} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className="live-dialog-content">
      <div className="spread">
        <h2 id="live-check-in-title">Live check-in</h2>
        <button type="button" aria-label="Close live check-in" onClick={close}><X size={18}/></button>
      </div>
      {checkIn ? <>
        <div className="live-dialog-shop">
          <strong>{checkIn.shop}</strong>
          <p>{checkIn.name} · {checkIn.territory}{checkIn.cover?' · Temporary cover':''}</p>
        </div>
        <dl className="gps-facts">
          <div><dt>{checkIn.identity==='Shop number'?'Entered shop number':'Outlet number'}</dt><dd>{checkIn.code}</dd></div>
          <div><dt>Matched identifier</dt><dd>{checkIn.identity}</dd></div>
          <div><dt>Device location</dt><dd>{point(checkIn.fix.lat, checkIn.fix.lng)}</dd></div>
          <div><dt>Saved outlet pin</dt><dd>{checkIn.pin ? point(...checkIn.pin) : 'Unavailable'}</dd></div>
          <div><dt>Captured</dt><dd>{stamp(checkIn.fix.captured)} IST</dd></div>
          <div><dt>Device accuracy</dt><dd>±{metres(checkIn.fix.accuracy)}</dd></div>
        </dl>
        <p><strong>{checkIn.location_status}</strong> · Review the evidence after the survey is submitted.</p>
        {checkIn.comparison&&<button className="detail-action" type="button" aria-expanded={expanded}
          onClick={()=>expand(!expanded)}>{expanded?'Hide distance':'Find diff'}</button>}
        {expanded&&checkIn.pin&&checkIn.comparison&&<div className="live-difference">
          <p><strong>{metres(checkIn.comparison.distance_m)}</strong> straight-line distance from the saved outlet pin</p>
          <p>Estimated separation with reported GPS accuracy: {metres(checkIn.comparison.nearest_m)}–{metres(checkIn.comparison.farthest_m)}.</p>
          {checkIn.fix.accuracy<=20_000_000&&
            <LocationPlot pin={checkIn.pin} fix={checkIn.fix} distance={checkIn.comparison.distance_m} radius={checkIn.radius_m}/>}
        </div>}
      </>:<p role="status">This check-in has ended or is no longer available.</p>}
    </div>
  </dialog>
}

export function LiveBeats({today, rep, territory}:{today:boolean; rep:string; territory:string}) {
  const [items, setItems] = useState<CheckIn[]>()
  const [unavailable, setUnavailable] = useState(false)
  const [selected, select] = useState('')

  useEffect(() => {
    if (!today) return
    const controller = new AbortController()
    let timer:ReturnType<typeof setTimeout>|undefined
    let pending = false
    const refresh = async () => {
      clearTimeout(timer)
      if (controller.signal.aborted || document.hidden || pending) return
      if (!navigator.onLine) {
        setUnavailable(true)
        return
      }
      pending = true
      try {
        const rows = await api<CheckIn[]>('live-check-ins', undefined, controller.signal)
        if (!controller.signal.aborted) {
          setItems(rows)
          setUnavailable(false)
        }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true)
      } finally {
        pending = false
        if (!controller.signal.aborted && !document.hidden) timer = setTimeout(refresh, 5000)
      }
    }
    const offline = () => setUnavailable(true)
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', offline)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', offline)
    }
  }, [today])

  const current = today && !unavailable ? items?.filter(item => Date.parse(item.expires) > Date.now() &&
    (!rep || item.rep===rep) && (!territory || item.territory===territory)) : undefined
  const key = (item:CheckIn) => item.rep + '/' + item.code
  return <section className="card live-beats" aria-labelledby="live-beats-title">
    <header className="spread">
      <h2 id="live-beats-title"><Radio size={19}/> Live</h2>
      <span className="live-caption">{current?.length ? current.length+' checked in' : 'Drafts with a matching shop code'}</span>
    </header>
    {!today ? <p>Choose today to see live check-ins.</p>:
      unavailable ? <p role="status">Live check-ins are unavailable. Daily beats are still available.</p>:
      !current ? <p role="status">Checking for live visits…</p>:
      current.length===0 ? <p>No live check-ins for this view.</p>:
      <ul>{current.map(item=><li key={key(item)}>
        <button type="button" className="live-stop" onClick={()=>select(key(item))}>
          <MapPin size={18} aria-hidden="true"/>
          <span><strong>{item.shop}</strong><small>{item.name} · {item.territory}{item.cover?' · Temporary cover':''}</small></span>
          <span className={'pill live-pill'+(item.location_status==='Within radius'?'':' warn')}>
            {item.location_status==='Within radius'?'Live':item.location_status}
          </span>
        </button>
      </li>)}</ul>}
    {selected&&<CheckInDetails checkIn={current?.find(item=>key(item)===selected)} close={()=>select('')}/>}
  </section>
}
