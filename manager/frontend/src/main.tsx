import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight, ClipboardCheck, LayoutGrid, LogOut, MapPinned, RefreshCw, Route, Wallet} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import {api, month, stamp, stale, type Account, type Overview, type Row} from './shared'
import {metrics} from './modules/metrics'
import {Board, Summary, Team} from './modules/Board'
import {Worklist} from './modules/Worklist'
import {Details} from './modules/Details'

const tabs=[['Needs action',LayoutGrid,'queue'],['Daily beats',Route,'beats'],
  ['Coverage',MapPinned,'coverage'],['Visits',ClipboardCheck,'visits'],['Commercial',Wallet,'trade']] as const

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
  const seq=useRef(0)
  const load=useCallback(async()=>{
    const id=++seq.current
    wait(true)
    try{
      const next=await api<Overview>('overview'+(day?'?day='+day:''))
      if(seq.current===id){set(next);fail('')}
    }catch(err){if(seq.current===id)fail((err as Error).message)}
    finally{if(seq.current===id)wait(false)}
  },[day])
  useEffect(()=>{
    if(row)return
    void load()
    const refresh=()=>{if(!document.hidden)void load()}
    window.addEventListener('focus',refresh)
    window.addEventListener('online',refresh)
    const timer=setInterval(refresh,index===0?15000:60000)
    return ()=>{
      seq.current++
      clearInterval(timer)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('online',refresh)
    }
  },[load,row,index])
  useEffect(()=>{
    if(notice){const timer=setTimeout(()=>notify(''),3500);return ()=>clearTimeout(timer)}
  },[notice])
  const m=useMemo(()=>d&&metrics(d,d.reps.filter(r=>(!area||r.territory===area)&&(!rep||r.code===rep)),type,index===0?day:''),
    [d,area,rep,type,day,index])
  async function logout(){
    try{await api('logout',{});location.replace('/')}catch{fail('Sign out failed. Check your connection and retry.')}
  }
  function pick(key=''){choose(key);search('')}
  function go(i:number){tab(i);pick();window.scrollTo(0,0)}
  const [title,,group]=tabs[index]
  const data=m?.[group]||{}
  const key=chosen in data?chosen:index===0 && !day && !data['Open work']?.length?'Suggestions':Object.keys(data)[0]
  const focus=(key:string)=>{
    pick(key)
    document.getElementById('work')?.scrollIntoView({block:'start'})
  }
  return <>
    <header><div className="wrap">
      <Brand/>
      <nav>{tabs.map(([name,Icon],i)=><button className={index===i?'active':''} key={name} onClick={()=>go(i)}>
        <Icon size={17}/>{name}</button>)}</nav>
      <button className="logout" title={account.name+' · Sign out'} aria-label="Sign out" onClick={logout}>
        <span>{account.name.split(' ').slice(0,2).map(n=>n[0]).join('')}</span><LogOut size={17}/>
      </button>
    </div></header>
    <main className="wrap">
      <div className="heading spread"><h1>{title}</h1>
        <button className="refresh" disabled={busy} onClick={load}><RefreshCw size={15}/>
          {busy?'Refreshing…':d?'Updated '+stamp(d.synced)+' IST':'Retry'}</button></div>
      {error&&<p role="alert">{error} {d&&'Showing the last refresh.'}</p>}
      {notice&&<p role="status">{notice}</p>}
      {d&&m&&<>
        <div className="filters">
          <label className="date">{index===0?'Inbox date':'Activity'}
            <input aria-label="Activity date" type="date" value={index===0?day:day||d.today}
              onChange={e=>{date(e.target.value);pick()}}/></label>
          <select aria-label="Territory" value={area} onChange={e=>{territory(e.target.value);person('');pick()}}>
            <option value="">All territories</option>
            {d.reps.map(r=><option key={r.code}>{r.territory}</option>)}
          </select>
          <select aria-label="BDM" value={rep} onChange={e=>{person(e.target.value);pick()}}>
            <option value="">All BDMs</option>
            {d.reps.filter(r=>!area||r.territory===area).map(r=><option key={r.code} value={r.code}>{r.name}</option>)}
          </select>
          <select aria-label="Outlet type" value={type} onChange={e=>{kind(e.target.value);pick()}}>
            <option value="">All outlet types</option>
            {[...new Set(d.shops.map(s=>s.type))].sort().map(t=><option key={t}>{t}</option>)}
          </select>
          {(area||rep||type||day||query)&&<button onClick={()=>{date('');person('');territory('');kind('');pick()}}>Reset</button>}
          <button className="sync" onClick={()=>go(1)}><i/>{m.team.filter(r=>stale(r,d)).length} of {m.team.length} stale or unseen</button>
        </div>
        {index===0?<Board m={m} pick={focus} territory={code=>{person(code);focus('Missed billers')}}/>:<>
          {index===2&&<p>Coverage on {d.day} · {m.coverage.Covered.length} of {m.coverage.Eligible.length} eligible outlets with supported or accepted conversations.
            {d.frozen?' Cohort frozen.':' Current eligibility estimate.'} Billing and historical logs through {d.shops[0]&&month(d.shops[0].period)}.</p>}
          {index===3&&<p>Field submissions on {d.day}. Recaps are BDM reports. Independent merchant confirmation is unavailable.</p>}
          {index===4&&<p>Activity on {d.day}. Managers record decisions manually against external references.</p>}
          <Summary data={data} tab={title} choose={pick} selected={key}/>
          {index===1&&<Team m={m} d={d} select={code=>{person(code);pick()}}/>}
        </>}
        <div id="work">
          {index===0&&<div className="chips">{Object.entries(data).map(([k])=>
            <button key={k} className={key===k?'chosen':''} onClick={()=>pick(k)}>{k}</button>)}</div>}
          <Worklist key={title+key} rows={data[key]||[]} title={key} d={d} open={open} query={query} setQuery={search}/>
        </div>
        {row&&<Details row={row} d={d} close={()=>open(undefined)}
          refresh={()=>{open(undefined);notify('Saved · Available to the BDM on sync')}}/>}
      </>}
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
