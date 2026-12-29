import {useEffect, useId, useRef, useState} from 'react'
import {api, stamp, type Visit} from '../shared'

type Point = [number, number]
type Reading = {lat:number;lng:number;accuracy:number;captured:string}
type Comparison = {distance_m:number;nearest_m:number;farthest_m:number;relationship:'outside'|'within'|'overlap'}
type LocationEvidence = {
  pin:Point|null; pin_source:'assessment'|'current'; assessed_at:string|null; fix:Reading|null
  radius_m:number; max_accuracy_m:number; max_offset_s:number; capture_offset_s:number|null
  comparison:Comparison|null
  original:{proximity:string;distance_m:number|null;card:string|null;ambiguous:boolean}
}

export function metres(value:number) {
  if(value>=1e9) return 'Over 1 million km'
  if(value>=1000) return (value/1000).toLocaleString('en-IN',{maximumFractionDigits:1})+' km'
  return Math.round(value).toLocaleString('en-IN')+' m'
}

export function LocationPlot({pin,fix,distance,radius}:{pin:Point;fix:Reading;distance:number;radius:number}) {
  const width=420, height=235, margin=24
  const radians=Math.PI/180
  const shopLat=pin[0]*radians, fixLat=fix.lat*radians, deltaLng=(fix.lng-pin[1])*radians
  const bearing=Math.atan2(Math.sin(deltaLng)*Math.cos(fixLat),
    Math.cos(shopLat)*Math.sin(fixLat)-Math.sin(shopLat)*Math.cos(fixLat)*Math.cos(deltaLng))
  const east=distance*Math.sin(bearing), south=-distance*Math.cos(bearing)
  const left=Math.min(-radius,east-fix.accuracy), right=Math.max(radius,east+fix.accuracy)
  const top=Math.min(-radius,south-fix.accuracy), bottom=Math.max(radius,south+fix.accuracy)
  const scale=Math.min((width-2*margin)/(right-left),(height-2*margin)/(bottom-top))
  const x=(m:number)=>width/2+(m-(left+right)/2)*scale
  const y=(m:number)=>height/2+(m-(top+bottom)/2)*scale
  const shopX=x(0), shopY=y(0), fixX=x(east), fixY=y(south)
  const scaleTarget=75/scale
  const order=10**Math.floor(Math.log10(scaleTarget))
  const scaleMetres=order*(scaleTarget/order>=5?5:scaleTarget/order>=2?2:1)
  const barEnd=margin+scaleMetres*scale

  return <figure className="gps-plot">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Location diagram. Device reading is ${metres(distance)} from the outlet pin.`}>
      <circle className="gps-device-radius" cx={fixX} cy={fixY} r={fix.accuracy*scale}/>
      <circle className="gps-outlet-radius" cx={shopX} cy={shopY} r={radius*scale}/>
      <line className="gps-separation" x1={shopX} y1={shopY} x2={fixX} y2={fixY}/>
      <circle className="gps-device-point" cx={fixX} cy={fixY} r={6}/>
      <path className="gps-outlet-point" d={`M${shopX-5},${shopY}h10m-5,-5v10`}/>
      <path className="gps-scale" d={`M${margin},${height-14}v-5H${barEnd}v5`}/>
      <text className="gps-plot-label" x={margin} y={height-24}>{metres(scaleMetres)}</text>
      <text className="gps-plot-label" x={width-margin} y={23} textAnchor="end">↑ N</text>
    </svg>
    <figcaption>
      <span className="gps-key outlet">Outlet pin and {metres(radius)} boundary</span>
      <span className="gps-key device">Device point and accuracy circle</span>
    </figcaption>
  </figure>
}

function LocationFacts({evidence:e}:{evidence:LocationEvidence}) {
  const {pin,fix,comparison,original}=e
  const stale=e.capture_offset_s!=null&&e.capture_offset_s>e.max_offset_s
  const coarse=fix!=null&&fix.accuracy>e.max_accuracy_m
  const status=!comparison?'Comparison unavailable':stale?'Reading outside the capture window':
    comparison.relationship==='outside'?'Outside the expected area':
      comparison.relationship==='overlap'||coarse?'Inconclusive':'Within the outlet boundary'
  const historical=e.pin_source==='current'
  return <>
    <p className="gps-status"><strong>{status}</strong>
      {historical&&pin&&<small>Comparison uses the current outlet pin. The original pin was not recorded.</small>}
    </p>
    {!pin&&<p>{historical?'The outlet has no current pin for comparison.':'The outlet had no pin when this visit was assessed.'}</p>}
    {!fix&&<p>No device location was submitted for this visit.</p>}
    {pin&&fix&&comparison&&(fix.accuracy<=20_000_000
      ? <LocationPlot pin={pin} fix={fix} distance={comparison.distance_m} radius={e.radius_m}/>
      : <p>The reported accuracy is too broad to draw a useful location diagram.</p>)}
    <dl className="gps-facts">
      {comparison&&<>
        <div><dt>Straight-line distance</dt><dd>{metres(comparison.distance_m)}</dd></div>
        <div><dt>Closest estimated separation</dt><dd>{metres(comparison.nearest_m)}</dd></div>
      </>}
      <div><dt>Device accuracy radius</dt><dd>{fix?metres(fix.accuracy):'Unavailable'}</dd></div>
      <div><dt>Outlet boundary</dt><dd>{metres(e.radius_m)}</dd></div>
      <div><dt>Location captured</dt><dd>{fix?stamp(fix.captured)+' IST':'Unavailable'}</dd></div>
      <div><dt>Shop card</dt><dd>{original.card||'Unavailable'}</dd></div>
    </dl>
    <p><strong>Original assessment</strong> · {original.proximity}
      {original.distance_m!=null&&` · ${metres(original.distance_m)} from the outlet pin`}
      {e.assessed_at&&` · ${stamp(e.assessed_at)} IST`}</p>
    {stale&&<p>The reading was {Math.round(e.capture_offset_s!)} s from visit start. The capture window is {e.max_offset_s} s.</p>}
    {coarse&&<p>The reported accuracy exceeds the {metres(e.max_accuracy_m)} limit for automatic support.</p>}
    {comparison?.relationship==='overlap'&&<p>The device accuracy circle crosses the outlet boundary.</p>}
    {original.ambiguous&&<p><strong>Counter unclear.</strong> Nearby or shared pins can place more than one outlet in the same area.</p>}
  </>
}

export function EvidenceReview({visit,continueReview}:{visit:Visit;continueReview:()=>void}) {
  const [open,setOpen]=useState(false)
  const [evidence,setEvidence]=useState<LocationEvidence>()
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  const heading=useRef<HTMLHeadingElement>(null)
  const button=useRef<HTMLButtonElement>(null)
  const headingId=useId()

  useEffect(()=>{if(open)heading.current?.focus()},[open])
  useEffect(()=>{
    if(!open||evidence)return
    let active=true
    api<LocationEvidence>(`visits/${encodeURIComponent(visit.rep)}/${encodeURIComponent(visit.id)}/evidence`)
      .then(result=>{if(active)setEvidence(result)})
      .catch((err:Error)=>{if(active)setError(err.message)})
    return ()=>{active=false}
  },[open,attempt,visit.rep,visit.id,evidence])

  return <>
    {!open&&<button ref={button} className="detail-action" type="button"
      onClick={()=>{setError('');setOpen(true)}}>Check GPS evidence</button>}
    {open&&<section className="gps-evidence" aria-labelledby={headingId}>
      <div className="gps-heading">
        <h5 tabIndex={-1} ref={heading} id={headingId}>Location comparison</h5>
        <button className="detail-action" type="button" onClick={()=>{
          setOpen(false)
          requestAnimationFrame(()=>button.current?.focus())
        }}>Hide comparison</button>
      </div>
      {evidence?<LocationFacts evidence={evidence}/>:error?
        <div className="gps-error">
          <p role="alert">{error}</p>
          <button className="detail-action" type="button" onClick={()=>{setError('');retry(n=>n+1)}}>Retry comparison</button>
        </div>:<p role="status">Loading location evidence…</p>}
      {(evidence||error)&&<button className="detail-action" type="button" onClick={continueReview}>Continue to review decision</button>}
    </section>}
  </>
}
