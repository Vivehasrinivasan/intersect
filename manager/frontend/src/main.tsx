import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight, CalendarDays, ChevronLeft, ChevronRight, ClipboardCheck, LayoutGrid, LogOut, MapPinned, Menu, RefreshCw, Route, Wallet, X} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import {api, month, stamp, stale, type Account, type Overview, type Row} from './shared'
import {metrics} from './modules/metrics'
import {Board, Summary, Team} from './modules/Board'
import {Worklist} from './modules/Worklist'
import {Details} from './modules/Details'
import {MonthlySummary} from './modules/MonthlySummary'
import {CoverDesk} from './modules/CoverDesk'
import {SurveyDesk} from './modules/SurveyDesk'
import {LiveBeats} from './modules/LiveBeats'

const tabs=[['Needs action',LayoutGrid,'queue'],['Daily beats',Route,'beats'],
  ['Coverage',MapPinned,'coverage'],['Visits',ClipboardCheck,'visits'],['Commercial',Wallet,'trade'],
  ['Monthly summary',CalendarDays,'monthly']] as const

function Brand(){
  return <div className="brand"><img src="/mark.svg" width="34" alt=""/>Intersect <span>Manager</span></div>
}
function App(){
  const [account,set]=useState<Account>()
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{api<Account>('account').then(set).catch(e=>fail(e.message))},[])
  if(!account?.signedIn)return <main className="login">
    <form onSubmit={async e=>{
      e.preventDefault()
      if(!account)return location.reload()
      wait(true);fail('')
      try{set(await api<Account>('login',{password:new FormData(e.currentTarget).get('password')||''}))}
      catch(err){fail((err as Error).message)}finally{wait(false)}
    }}>
      <Brand/><h1>Field operations</h1>
      {account&&!account.local&&<label>Manager password<input type="password" autoComplete="current-password" required name="password"/></label>}
      {error&&<p role="alert">{error}</p>}
      <button className="primary" disabled={busy||!account&&!error}>
        {account?'Open as '+account.name:error?'Retry':'Connecting…'} <ArrowRight size={18}/>
      </button>
    </form>
  </main>
  return <Dashboard account={account}/>
}

function Dashboard({account}:{account:Account}){
  const [d,set]=useState<Overview>()
  const [day,date]=useState('')
  const [period,setPeriod]=useState('')
  const [area,territory]=useState('')
  const [rep,person]=useState('')
  const [type,kind]=useState('')
  const [index,tab]=useState(0)
  const [chosen,choose]=useState('')
  const [query,search]=useState('')
  const [row,open]=useState<Row>()
  const [error,fail]=useState('')
  const [notice,notify]=useState('')
  const [busy,wait]=useState(false)
  const [menuOpen,setMenuOpen]=useState(false)
  const sidebar=useRef<HTMLDialogElement>(null)
  const chipsRef=useRef<HTMLDivElement>(null)
  const [chipScroll,setChipScroll]=useState({left:false,right:false})
  const seq=useRef(0)
  const pendingOverview=useRef<{day:string;id:number;request:Promise<boolean>}|null>(null)
  const hasOverview=useRef(false)
  const conversationVersion=useRef<number|undefined>(undefined)
  const syncChips=useCallback(()=>{
    const el=chipsRef.current
    if(!el){setChipScroll({left:false,right:false});return}
    setChipScroll({
      left:el.scrollLeft>4,
      right:el.scrollLeft+el.clientWidth<el.scrollWidth-4,
    })
  },[])
  useEffect(()=>{
    const el=sidebar.current
    if(!el)return
    if(menuOpen&&!el.open)el.showModal()
    else if(!menuOpen&&el.open)el.close()
  },[menuOpen])
  const load=useCallback((silent=false, afterChange=false)=>{
    if(!afterChange&&pendingOverview.current?.day===day)return pendingOverview.current.request
    const id=++seq.current
    const showFailure=!silent||!hasOverview.current
    if(showFailure)wait(true)
    const request=(async()=>{
      try{
        const next=await api<Overview>('overview'+(day?'?day='+day:''))
        if(seq.current===id){
          hasOverview.current=true
          conversationVersion.current=next.conversationVersion
          set(next);fail('');return true
        }
      }catch(err){
        if(seq.current===id&&showFailure)fail(err instanceof DOMException&&err.name==='TimeoutError'
          ?'The workspace took too long to load. Select Refresh dashboard to try again.'
          :(err as Error).message)
      }finally{
        if(pendingOverview.current?.id===id)pendingOverview.current=null
        if(seq.current===id)wait(false)
      }
      return false
    })()
    pendingOverview.current={day,id,request}
    return request
  },[day])
  useEffect(()=>{
    void load()
    return ()=>{
      seq.current++
      pendingOverview.current=null
    }
  },[load])
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden&&navigator.onLine&&!pendingOverview.current)void load(true)}
    window.addEventListener('focus',refresh)
    window.addEventListener('online',refresh)
    document.addEventListener('visibilitychange',refresh)
    const timer=setInterval(refresh,index===0?15000:60000)
    let closed=false
    let checking=false
    const chatTimer=setInterval(async()=>{
      if(checking||document.hidden||!navigator.onLine||!hasOverview.current||pendingOverview.current)return
      checking=true
      try {
        const {version}=await api<{version:number}>('conversation-version')
        if(!closed&&version!==conversationVersion.current&&!pendingOverview.current)await load(true)
      }catch{ /* The next check or dashboard refresh retries. */ }
      finally{checking=false}
    },4000)
    return ()=>{
      closed=true
      clearInterval(timer)
      clearInterval(chatTimer)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('online',refresh)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[load,index])
  useEffect(()=>{
    if(notice){const timer=setTimeout(()=>notify(''),3500);return ()=>clearTimeout(timer)}
  },[notice])
  useEffect(()=>{
    syncChips()
    window.addEventListener('resize',syncChips)
    return ()=>window.removeEventListener('resize',syncChips)
  },[syncChips,d,index])
  const m=useMemo(()=>d&&metrics(d,d.reps.filter(r=>(!area||r.territory===area)&&(!rep||r.code===rep)),type,index===0?day:''),
    [d,area,rep,type,day,index])
  async function logout(){
    try{await api('logout',{});location.replace('/')}catch{fail('Sign out failed. Check your connection and retry.')}
  }
  function pick(key=''){choose(key);search('')}
  function go(n: number) { tab(n); pick(); setMenuOpen(false); window.scrollTo(0, 0) }
  const [title,,group]=tabs[index]
  const data=group==='monthly'?{}:m?.[group]||{}
  const showCover=index===0&&chosen==='Temporary cover'
  const showSurveys=index===0&&chosen==='Survey duplicates'
  const duplicateOutlets=new Set(m?.repeatSurveys.map(r=>r.shop.code)).size
  const pending=(d?.pendingCover||0)+(d?.threads.filter(t=>t.category==='Cover request'&&t.state==='Requested').length||0)
  const key=chosen in data?chosen:index===0 && !day && !data['Open work']?.length?'Suggestions':Object.keys(data)[0]
  const focus=(key:string)=>{
    pick(key)
    document.getElementById('work')?.scrollIntoView({block:'start'})
    requestAnimationFrame(()=>{
      chipsRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({inline:'nearest',block:'nearest'})
      syncChips()
    })
  }
  function scrollChips(dir:-1|1){
    const el=chipsRef.current
    if(!el)return
    el.scrollBy({left:dir*Math.max(150,Math.round(el.clientWidth*0.65)),
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
  }
  return <>
    <a className="skip-link" href="#manager-main">Skip to main content</a>
    <header><div className="wrap">
      <button type="button" className="brand brand-trigger" aria-haspopup="dialog" aria-expanded={menuOpen}
        aria-label="Open sections menu" onClick={()=>setMenuOpen(true)}>
        <Menu size={20} className="brand-menu-icon" aria-hidden="true"/>
        <img src="/mark.svg" width="34" alt=""/>Intersect <span>Manager</span>
      </button>
      <nav aria-label="Manager sections">{tabs.map(([name,Icon],i)=><button
        aria-current={index===i?'page':undefined} className={index===i?'active':''} key={name} onClick={()=>go(i)}>
        <Icon size={17}/>{name}</button>)}</nav>
      <button className="logout" title={account.name+' · Sign out'} aria-label="Sign out" onClick={logout}>
        <span>{account.name.split(' ').slice(0,2).map(n=>n[0]).join('')}</span><LogOut size={17}/>
      </button>
    </div></header>
    <dialog ref={sidebar} className="nav-drawer" aria-label="Manager sections"
      onCancel={e=>{e.preventDefault();setMenuOpen(false)}}
      onClick={e=>{if(e.target===sidebar.current)setMenuOpen(false)}}>
      <div className="nav-drawer-inner">
        <div className="nav-drawer-head">
          <Brand/>
          <button type="button" className="nav-drawer-close" aria-label="Close sections menu" onClick={()=>setMenuOpen(false)}>
            <X size={20}/>
          </button>
        </div>
        <div className="nav-drawer-body">
          <small className="nav-drawer-label">Sections</small>
          <div className="nav-drawer-list">
            {tabs.map(([name,Icon],i)=><button key={name} type="button"
              aria-current={index===i?'page':undefined}
              className={'nav-drawer-item'+(index===i?' active':'')}
              onClick={()=>go(i)}>
              <Icon size={18}/>
              <span>{name}</span>
              {i===0&&pending>0&&<span className="cover-work-count" aria-label={pending+' pending requests'}>{pending}</span>}
            </button>)}
          </div>
        </div>
        <div className="nav-drawer-foot">
          <div className="nav-drawer-account">
            <span>{account.name.split(' ').slice(0,2).map(n=>n[0]).join('')}</span>
            <strong>{account.name}</strong>
          </div>
          <button type="button" className="nav-drawer-signout" onClick={logout}>
            <LogOut size={16}/> Sign out
          </button>
        </div>
      </div>
    </dialog>
    <main className="wrap" id="manager-main" tabIndex={-1}>
      <div className="heading spread"><h1>{title}</h1>
        <button className="refresh" aria-label="Refresh dashboard" disabled={busy} onClick={()=>void load()}><RefreshCw size={15}/>
          {busy?'Refreshing…':d?'Updated '+stamp(d.synced)+' IST':'Retry'}</button></div>
      {error&&<p className="dashboard-feedback dashboard-error" role="alert">{error} {d&&'Showing the last refresh.'}</p>}
      {!d&&busy&&!error&&<p className="dashboard-feedback" role="status">Loading outlets, visits and follow-ups…</p>}
      {notice&&<p className="dashboard-feedback" role="status">{notice}</p>}
      {d&&m&&<>
        <div className="filters">
          {group!=='monthly'&&<label className="date">{index===0?'Inbox date':'Activity'}
            <input aria-label="Activity date" type="date" value={index===0?day:day||d.today}
              onChange={e=>{date(e.target.value);pick()}}/></label>}
          <select aria-label="Territory" value={area} onChange={e=>{territory(e.target.value);person('');pick()}}>
            <option value="">All territories</option>
            {d.reps.map(r=><option key={r.code}>{r.territory}</option>)}
          </select>
          <select aria-label="BDM" value={rep} onChange={e=>{person(e.target.value);pick()}}>
            <option value="">All BDMs</option>
            {d.reps.filter(r=>group==='monthly'||!area||r.territory===area).map(r=><option key={r.code} value={r.code}>{r.name} · {r.territory}</option>)}
          </select>
          <select aria-label="Outlet type" value={type} onChange={e=>{kind(e.target.value);pick()}}>
            <option value="">All outlet types</option>
            {[...new Set(d.shops.map(s=>s.type))].sort().map(t=><option key={t}>{t}</option>)}
          </select>
          {(area||rep||type||day||query)&&<button onClick={()=>{date('');person('');territory('');kind('');pick()}}>Reset</button>}
          <button className="sync" onClick={()=>go(1)}><i/>{m.team.filter(r=>stale(r,d)).length} of {m.team.length} stale or unseen</button>
        </div>
        {group==='monthly'?<MonthlySummary overview={d} area={area} rep={rep} type={type} open={open}
          openDuplicates={()=>{go(0);pick('Survey duplicates')}}
          period={period||d.today.slice(0,7)} setPeriod={setPeriod}/>:<>
        {index===0?<Board m={m} pick={focus} territory={code=>{person(code);focus('Missed billers')}}/>:<>
          {index===2&&<p className="view-context">Coverage on {d.day} · {m.coverage.Covered.length} of {m.coverage.Eligible.length} eligible outlets with supported or accepted conversations.
            {d.frozen?' Cohort frozen.':' Current eligibility estimate.'} Billing and historical logs through {d.shops[0]&&month(d.shops[0].period)}.</p>}
          {index===3&&<p className="view-context">Field submissions on {d.day}. Select a row to read the full visit report.</p>}
          {index===4&&<p className="view-context">Activity on {d.day}. Record decisions against external order and payment references.</p>}
          <Summary data={data} tab={title} choose={pick} selected={key}/>
          {index===1&&<>
            <LiveBeats key={day} today={(!day||day===d.today)&&d.day===d.today} rep={rep} territory={area}/>
            <Team m={m} d={d} select={code=>{person(code);pick()}}/>
          </>}
        </>}
        <div id="work">
          {index===0&&<div className="chips-bar">
            {chipScroll.left&&<button type="button" className="chips-scroll" aria-label="Scroll tabs left" onClick={()=>scrollChips(-1)}>
              <ChevronLeft size={17}/>
            </button>}
            <div className="chips" ref={chipsRef} onScroll={syncChips}>{Object.keys(data).flatMap(k=>{
              const button=<button key={k} aria-pressed={!showCover&&!showSurveys&&key===k} className={!showCover&&!showSurveys&&key===k?'chosen':''}
                onClick={()=>pick(k)}>{k}</button>
              return k==='Open work'?[button,<button key="Temporary cover" aria-pressed={showCover}
                className={showCover?'chosen cover-work-chip':'cover-work-chip'} onClick={()=>pick('Temporary cover')}>
                Temporary cover
                {pending>0&&<span className="cover-work-count" aria-label={pending+' pending requests'}>{pending}</span>}
              </button>,<button key="Survey duplicates" aria-pressed={showSurveys}
                className={showSurveys?'chosen cover-work-chip':'cover-work-chip'} onClick={()=>pick('Survey duplicates')}>
                Survey duplicates {duplicateOutlets>0&&<span className="cover-work-count">{duplicateOutlets}</span>}
              </button>]:[button]
            })}</div>
            {chipScroll.right&&<button type="button" className="chips-scroll" aria-label="Scroll tabs right" onClick={()=>scrollChips(1)}>
              <ChevronRight size={17}/>
            </button>}
          </div>}
          {showCover?<CoverDesk overview={d} refresh={()=>void load(true,true)} open={open}/>:showSurveys?
            <SurveyDesk rows={m.repeatSurveys} archived={m.archivedSurveys} overview={d} query={query} search={search} open={open}/>:
            <Worklist key={title+key} rows={data[key]||[]} title={key} d={d} open={open} query={query} setQuery={search}/>}
        </div></>}
        {row&&<Details row={row} d={d} close={()=>open(undefined)} reload={()=>load(true)}
          refresh={()=>{notify('Saved · Available to the BDM');return load(true,true)}}/>}
      </>}
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
