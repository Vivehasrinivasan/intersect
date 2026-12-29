import { useState, useRef, useEffect } from 'react'
import { Camera, LocateFixed, Check, ArrowRight, MapPin } from 'lucide-react'
import { displayDate, localDay, shift, type Fix, type Shop, type Visit } from '../../shared/models'
import { ApiError, endLiveCheckIn, shareLiveCheckIn, type Field } from '../../shared/sync'
import { ReviewQuestions } from './ReviewQuestions'
import { BillingTable } from '../outlets/BillingTable'

const prompts: Record<string, string[]> = {
  'General Trade': [
    'How did unit purchases change?',
    'What held back the last sale?',
    'Offer or training needed',
    'Payment outcome',
    'Next order',
  ],
  'Mobile Specialist': [
    'How did purchases change?',
    'Any missing models or variants?',
    'Stock or demo support',
    'Payment outcome',
    'Variants to replenish',
  ],
  'Premium Reseller': [
    'How did units and value change?',
    'Any display or conversion issues?',
    'Demo or display support',
    'Payment or dispute',
    'Next model mix',
  ],
  'Multi-Yard': [
    'Which branch did you review?',
    'Is stock at the right branch?',
    'Transfer or supply plan',
    'Branch payment outcome',
    'Order and receiving location',
  ],
}

export function beginVisit(s: Shop, outcome = 'Owner'): Visit {
  const started = new Date().toISOString()
  const monthEnd = shift(s.period + '-01', 32).slice(0, 7) + '-01'
  const closedDate = shift(monthEnd, -1)
  return {
    kind: 'visit',
    code: s.code,
    started,
    finished: '',
    outcome,
    fix: null,
    card: '',
    exception: '',
    review: '',
    review_previous: shift(s.period + '-01', -1),
    review_current: closedDate <= localDay(started) ? closedDate : null,
    blocker: '',
    action: '',
    assignee: outcome === 'Cover request' ? 'Manager' : 'BDM',
    due: null,
    payment: 'None',
    amount: 0,
    reference: '',
    order: '',
    quantity: 0,
    no_order: '',
    recap: 'Unavailable',
  }
}

async function readCard(file: File) {
  const { default: decode } = await import('jsqr')
  const image = await createImageBitmap(file)
  const ratio = Math.min(1, 1200 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = image.width * ratio
  canvas.height = image.height * ratio
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const data = context.getImageData(0, 0, canvas.width, canvas.height)
  const code = decode(data.data, data.width, data.height)?.data
  if (!code || code.length > 500)
    throw Error('Cannot read this card. Retake the photo or enter its code.')
  return code
}
export function VisitForm({
  field,
  shop,
  done,
  report,
  shopCodes = [],
}: {
  field: Field
  shop: Shop
  done: (saved: boolean) => void
  report?: () => void
  shopCodes?: string[]
}) {
  const v = field.draft!
  const [message, setMessage] = useState('')
  const [evidenceMessage,setEvidenceMessage]=useState('')
  const [checkInMessage,setCheckInMessage]=useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [locating, setLocating] = useState(false)
  const latest = useRef(v)
  const active = useRef(true)
  const pendingFix = useRef<Promise<Fix | null> | null>(null)
  const liveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const liveAttempt = useRef(0)
  const shareTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mayBeLive = useRef(!!v.fix)
  const recapHeading=useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!v.fix && v.outcome === 'Owner' && Date.now() - Date.parse(v.started) < 3000) locate()
    return () => {
      active.current = false
      clearTimeout(shareTimer.current)
    }
  }, [])
  useEffect(()=>{
    if(confirm)recapHeading.current?.focus()
  },[confirm])
  function stopSharing() {
    clearTimeout(shareTimer.current)
    const draft = latest.current
    const attempt = ++liveAttempt.current
    if (active.current) setCheckInMessage('')
    if (mayBeLive.current) {
      mayBeLive.current = false
      liveQueue.current = liveQueue.current.then(() => endLiveCheckIn(draft)).catch(() => {
        if (liveAttempt.current === attempt) mayBeLive.current = true
      })
    }
  }
  function edit(changes: Partial<Visit>) {
    const changedCode = changes.card !== undefined && changes.card.trim() !== latest.current.card.trim()
    if (changedCode || ['Call', 'Skipped', 'Cover request'].includes(changes.outcome || '')) stopSharing()
    latest.current = { ...latest.current, ...changes }
    void field.saveDraft(latest.current)
    if (changedCode && latest.current.card.trim()) {
      const attempt = liveAttempt.current
      shareTimer.current = setTimeout(() => { void locate(false, attempt) }, 750)
    }
  }
  function readLocation() {
    if (!navigator.geolocation) return Promise.resolve(null)
    pendingFix.current ??= new Promise<Fix | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(position => {
        const { latitude: lat, longitude: lng, accuracy } = position.coords
        resolve({ lat, lng, accuracy, captured: new Date(position.timestamp).toISOString() })
      }, () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 })
    }).finally(() => { pendingFix.current = null })
    return pendingFix.current
  }
  async function locate(visible = true, attempt?: number) {
    if (visible) setLocating(true)
    if (attempt !== undefined && latest.current.card.trim()) setCheckInMessage('Checking code…')
    const saved = latest.current.fix
    const fix = !visible && saved && Math.abs(Date.now() - Date.parse(saved.captured)) <= 10_000
      ? saved : await readLocation().catch(() => null)
    if (!active.current) return
    if (visible) {
      setLocating(false)
      setEvidenceMessage(fix ? '' : 'Location unavailable. Choose an exception below.')
    }
    if (!fix) {
      if (attempt !== undefined && attempt === liveAttempt.current && latest.current.card.trim()) {
        setCheckInMessage('Location not shared. Try Refresh location.')
      }
      return
    }
    if (!visible && attempt !== liveAttempt.current) return
    if (fix !== latest.current.fix) edit({ fix })
    const draft = latest.current
    const card = draft.card.trim()
    if (attempt === undefined || attempt !== liveAttempt.current || !card ||
        ['Call', 'Skipped', 'Cover request'].includes(draft.outcome)) return
    if (!navigator.onLine) {
      setCheckInMessage('Offline · location not shared')
      return
    }
    liveQueue.current = liveQueue.current.then(async () => {
      if (attempt !== liveAttempt.current) return
      mayBeLive.current = true
      await shareLiveCheckIn(draft, card, fix)
      if (active.current && attempt === liveAttempt.current) setCheckInMessage('Location shared with Manager')
    }).catch(error => {
      if (active.current && attempt === liveAttempt.current) {
        setCheckInMessage(error instanceof ApiError && error.status < 500
          ? error.message : 'Could not share location. Try Refresh location.')
      }
    })
  }
  function refreshLocation() {
    clearTimeout(shareTimer.current)
    void locate(true, ++liveAttempt.current)
  }
  const conversation = ['Staff', 'Owner'].includes(v.outcome)
  const call = v.outcome === 'Call'
  const scheduleChange = ['Skipped', 'Cover request'].includes(v.outcome)
  const trimmedCard = v.card.trim().toUpperCase()
  const codeMismatch = !call && !scheduleChange && !!trimmedCard && trimmedCard !== shop.code.toUpperCase() &&
    shopCodes.some(code => code.toUpperCase() === trimmedCard)
  const labels = prompts[shop.type] || prompts['General Trade']
  const needsTask = !conversation || v.payment === 'Promised' || !!v.action.trim() || !!v.due
  const allowOrder = !!shop.status && !['hold', 'inactive'].includes(shop.status)
  const noHistory = !Object.keys(shop.billing).length
  const visitDay = localDay(v.started)
  const tasks = (
    <div className="fields">
      <label>Next action{!needsTask&&' (optional)'}<input
        required={needsTask}
        maxLength={500}
        placeholder={v.outcome==='Cover request'?'Why do you need cover?':needsTask ? 'What happens next?' : 'Next step, if agreed'}
        value={v.action}
        onChange={(e) => edit({ action: e.target.value })}
      /></label>
      <div className="split">
        <label>
          Assigned to
          <select
            disabled={v.outcome === 'Cover request'}
            value={v.assignee}
            onChange={(e) => edit({ assignee: e.target.value })}
          >
            <option>BDM</option>
            <option>Manager</option>
          </select>
        </label>
        <label>
          {v.outcome==='Cover request'?'Requested cover date':'Due date'}
          <input
            type="date"
            required={needsTask}
            min={localDay(v.started)}
            value={v.due || ''}
            onChange={(e) => edit({ due: e.target.value || null })}
          />
        </label>
      </div>
    </div>
  )
  async function finish() {
    setBusy(true)
    active.current = false
    try {
      const payload = { ...v, finished: new Date().toISOString() }
      if (!conversation) {
        payload.review = ''
        payload.review_previous = null
        payload.review_current = null
        payload.blocker = ''
        payload.questions = []
      }
      if (scheduleChange || call) {
        payload.fix = null
        payload.card = ''
      }
      if (v.outcome==='Cover request') payload.exception=payload.action
      await field.submit(payload)
      stopSharing()
      done(true)
    } catch (error) {
      active.current = true
      setMessage(error instanceof Error ? error.message : 'Unable to save. Check available storage and retry.')
      setBusy(false)
    }
  }
  if (confirm)
    return (
      <section className="fields visit-recap">
        <h2 tabIndex={-1} ref={recapHeading}>Visit recap</h2>
        <p>
          {shop.name} · {v.outcome}
        </p>
        {conversation && (
          <>
            {v.review_previous && v.review_current && (
              <p>Purchase comparison · {displayDate(v.review_previous, { dateStyle: 'medium' })} → {displayDate(v.review_current, { dateStyle: 'medium' })}</p>
            )}
            <b>{v.review}</b>
            <p>{v.blocker}</p>
            {v.questions?.map((item,i)=><p key={i}><strong>{item.question}</strong> · {item.answer}</p>)}
            <p>
              Payment · {v.payment} {v.amount || ''} {v.reference}
            </p>
            <p>
              {v.quantity
                ? 'Order request · ' + v.quantity + ' × ' + v.order
                : 'No order · ' + v.no_order}
            </p>
          </>
        )}
        {v.action && (
          <p>
            {v.assignee} · {v.action} by {v.due}
          </p>
        )}
        {conversation && (
          <label>
            Retailer response · recorded by you
            <select value={v.recap} onChange={(e) => edit({ recap: e.target.value })}>
              {['Unavailable', 'Agreed', 'Declined', 'Disputed'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
        {message && <p role="alert">{message}</p>}
        <div className="visit-footer">
          <button onClick={() => setConfirm(false)} disabled={busy}>Edit answers</button>
          <button className="primary" disabled={busy} onClick={finish}>
            <Check />
            {busy?'Saving…':scheduleChange?'Save change':call?'Finish call':'Finish visit'}
          </button>
        </div>
      </section>
    )
  return (
    <form
      className="fields visit-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (conversation && (!v.review_previous || !v.review_current || v.review_previous >= v.review_current)) {
          setMessage('Choose both purchase dates, with the previous date before the current date.')
          return
        }
        if (conversation && v.questions?.some(item=>!item.question.trim() || !item.answer.trim())) {
          setMessage('Complete or remove the additional questions.'); return
        }
        setMessage('')
        setConfirm(true)
        e.currentTarget.closest('dialog')?.scrollTo(0, 0)
      }}
    >
      <label>
        Visit outcome
        <select
          value={v.outcome}
          onChange={(e) =>
            edit({
              outcome: e.target.value,
              quantity: 0,
              order: '',
              amount: 0,
              payment: 'None',
              reference: '',
              no_order: '',
              recap: 'Unavailable',
              assignee: e.target.value === 'Cover request' ? 'Manager' : 'BDM',
              exception: '',
            })
          }
        >
          {[
            'Owner',
            'Staff',
            'Closed',
            'Unavailable',
            'Wrong address',
            'Call',
            'Skipped',
            'Cover request',
          ].filter(x=>x!=='Cover request'||v.outcome==='Cover request').map((x) => (
            <option key={x} value={x}>
              {['Owner', 'Staff'].includes(x) ? 'Spoke to ' + x.toLowerCase() : x}
            </option>
          ))}
        </select>
      </label>
      {v.outcome==='Skipped' && (
        <label>
          Reason
          <input
            required
            maxLength={500}
            value={v.exception}
            onChange={(e) => edit({ exception: e.target.value })}
          />
        </label>
      )}
      {!call && !scheduleChange && (
        <section className="evidence fields">
          <strong>
            <MapPin size={16} />{' '}
            {shop.shared || shop.nearby
              ? 'Nearby counters · check the shop card'
              : shop.pin
                ? 'Check in at the counter'
                : 'Master pin missing'}
          </strong>
          <label>Shop number or card code<input
            maxLength={500}
            placeholder="Enter shop number or registered card code"
            aria-label="Counter card"
            aria-describedby="visit-shop-code-hint"
            value={v.card}
            onChange={(e) => edit({ card: e.target.value })}
          /></label>
          <small id="visit-shop-code-hint">Outlet number <strong>{shop.code}</strong> · Use the registered card if enrolled.</small>
          <div className="split evidence-actions">
            <button type="button" disabled={locating} onClick={refreshLocation}>
              <LocateFixed />
              {locating ? 'Locating…' : v.fix ? 'Refresh location' : 'Get location'}
            </button>
            <label className="button evidence-scan">
              <Camera />
              {v.card?'Scan again':'Scan card'}
              <input
                className="hidden"
                type="file"
                accept="image/*"
                capture="environment"
                aria-label="Scan shop card"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (file)
                    try {
                      const card = await readCard(file)
                      if (active.current) edit({ card })
                      setEvidenceMessage('')
                    } catch (err) {
                      if(active.current)setEvidenceMessage(err instanceof Error?err.message:'Could not read the shop card.')
                    }
                }}
              />
            </label>
          </div>
          <div className="evidence-readout">
            <small>{v.fix?'Location captured · ±'+Math.ceil(v.fix.accuracy)+' m':'Location pending'}</small>
            <small aria-live="polite">{checkInMessage || (v.card?'Shop code entered':'Shop code pending')}</small>
          </div>
          <label>Exception reason<select
            aria-label="Exception reason"
            required={!v.card.trim() || !v.fix}
            value={v.exception}
            onChange={(e) => edit({ exception: e.target.value })}
          >
            <option value="">Exception reason if proof is missing</option>
            {[
              'Card unavailable',
              'GPS unavailable or inaccurate',
              'Shared location',
              'Missing pin',
              'Merchant declined',
              'Other · request review',
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select></label>
          <small>A matching code shares one location reading with the manager for up to 15 minutes.</small>
          {codeMismatch && <small role="alert">This code belongs to a different outlet. Submitting will auto-cancel this visit.</small>}
          {evidenceMessage && <small role="alert">{evidenceMessage}</small>}
        </section>
      )}
      {conversation ? (
        <>
          <div className="visit-reference">
            <details><summary>Last six months of billing</summary><BillingTable shop={shop}/></details>
            {report&&<button type="button" onClick={report}>Open six-month visit report</button>}
          </div>
          <section className="fields visit-section purchase-comparison">
            <strong>1 · Purchase comparison</strong>
            <div className="split">
              <label>
                Previous period date
                <input type="date" required max={v.review_current ? shift(v.review_current, -1) : visitDay}
                  value={v.review_previous || ''} onChange={(e) => edit({ review_previous: e.target.value || null })} />
              </label>
              <label>
                Current period date
                <input type="date" required min={v.review_previous ? shift(v.review_previous, 1) : undefined}
                  max={visitDay} value={v.review_current || ''}
                  onChange={(e) => edit({ review_current: e.target.value || null })} />
              </label>
            </div>
            <label>
              {shop.recovery ? 'What changed since the last order?' : noHistory ? 'What did the shop say about iPhone purchases?' : labels[0]}
              <textarea required rows={3} maxLength={500} value={v.review}
                placeholder="Describe the change, or say if the shop couldn't compare."
                onChange={(e) => edit({ review: e.target.value })} />
            </label>
          </section>
          <section className="fields visit-section">
          <label>
            2 · {labels[1]}
            <input
              required
              maxLength={500}
              placeholder="Stock, price, demand…"
              value={v.blocker}
              onChange={(e) => edit({ blocker: e.target.value })}
            />
          </label>
          <div className="chips">
            {['Stock shortage', 'Low demand', 'Margin', 'No blocker'].map((x) => (
              <button type="button" key={x} aria-pressed={v.blocker===x} onClick={() => edit({ blocker: x })}>
                {x}
              </button>
            ))}
          </div>
          </section>
          <section className="fields visit-section">
          <strong>3 · {labels[2]}</strong>
          {tasks}
          </section>
          <section className="fields visit-section">
          <label>
            4 · {labels[3]}
            <select
              value={v.payment}
              onChange={(e) => edit({ payment: e.target.value, amount: 0, reference: '' })}
            >
              <option value="None">No payment</option>
              <option>Reported</option>
              <option>Promised</option>
              <option>Disputed</option>
            </select>
          </label>
          {v.payment !== 'None' && (
            <>
              <input
                required={v.payment !== 'Disputed'}
                type="number"
                placeholder="Amount in ₹"
                aria-label="Amount"
                min="1"
                max="999999999"
                value={v.amount || ''}
                onChange={(e) => edit({ amount: +e.target.value })}
              />
              <input
                placeholder="Reference or dispute note"
                maxLength={500}
                aria-label="Reference"
                value={v.reference}
                onChange={(e) => edit({ reference: e.target.value })}
              />
              <small>Pending reconciliation · outstanding balance unavailable</small>
            </>
          )}
          </section>
          <section className="fields visit-section">
          <strong>5 · {labels[4]}</strong>
          {allowOrder ? (
            <div className="split">
              <input
                maxLength={500}
                aria-label="Model"
                required={v.quantity > 0}
                placeholder="Model / variant"
                value={v.order}
                onChange={(e) => edit({ order: e.target.value })}
              />
              <input
                type="number"
                min="1"
                max="9999"
                required={!!v.order}
                aria-label="Units"
                placeholder="Units"
                value={v.quantity || ''}
                onChange={(e) => edit({ quantity: +e.target.value, no_order: '' })}
              />
            </div>
          ) : (
            <small>Account needs review before orders.</small>
          )}
          {!v.quantity && (
            <input
              maxLength={500}
              required
              aria-label="No order reason"
              placeholder="Reason for no order"
              value={v.no_order}
              onChange={(e) => edit({ no_order: e.target.value })}
            />
          )}
          </section>
          <ReviewQuestions items={v.questions || []} change={questions=>edit({questions})}/>
        </>
      ) : (
        <>
          <strong>{v.outcome==='Cover request'?'Send a request to the manager':call ? 'Call notes and next step' : 'Retry plan'}</strong>
          {tasks}
        </>
      )}
      <small className="draft-status" role="status">{field.draftSaveFailed?'Draft storage failed. Retry before closing.':field.deviceSaved?'Draft saved on this device':'Saving draft to this device…'}</small>
      {field.draftSaveFailed&&<button type="button" onClick={()=>void field.saveDraft(latest.current)}>Retry saving draft</button>}
      {message&&<p role="alert">{message}</p>}
      <div className="visit-footer">
      <button className="primary" disabled={locating}>
        Review recap
        <ArrowRight />
      </button>
      <button
        type="button"
        onClick={() => {
          if (window.confirm('Discard this visit draft?')) {
            active.current = false
            stopSharing()
            void field.saveDraft()
            done(false)
          }
        }}
      >
        Discard draft
      </button>
      </div>
    </form>
  )
}
