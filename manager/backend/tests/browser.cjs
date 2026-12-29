const {spawn}=require('child_process'),fs=require('fs'),path=require('path')
const url='http://127.0.0.1:9447'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-background-networking','--disable-sync','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=9447','--user-data-dir='+path.resolve('browser-'+Date.now()),'about:blank'],{windowsHide:true,stdio:'ignore'})
async function main(){
  let pages
  for (let i=0;i<110&&!pages;i++){await sleep(200);try{pages=await(await fetch(url+'/json')).json()}catch{}}
  if(!pages)throw Error('No browser')
  const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
  await new Promise(r=>ws.onopen=r)
  let id=0;const jobs={}
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id)jobs[m.id](m.result);if(m.method==='Runtime.exceptionThrown')console.error(m.params.exceptionDetails.text)}
  const send=(method,params={})=>new Promise(r=>{jobs[++id]=r;ws.send(JSON.stringify({method,id,params}))})
  const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value}
  const wait=async text=>{for(let i=0;i<60;i++){if(await ev('document.body.innerText.includes('+JSON.stringify(text)+')'))return;await sleep(150)}throw Error('missing '+text+' '+(await ev('document.body.innerText.slice(0,170)')))}
  const click=async selector=>{await ev('document.querySelector('+JSON.stringify(selector)+').click()'); await sleep(260)}
  const fill=async(selector,text)=>{
    await ev('(()=>{const field=document.querySelector('+JSON.stringify(selector)+');field.focus();field.select()})()')
    await send('Input.insertText',{text})
  }
  const choose=async(selector,value)=>ev(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});
    input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  const cookie=async(port)=>(await send('Network.getCookies',{urls:['http://127.0.0.1:'+port]})).cookies.map(c=>c.name+'='+c.value).join('; ')
  const fixtureApi=async(port,session,endpoint,body)=>{
    const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{
      headers:{cookie:session,'X-Beatline':'1','Content-Type':'application/json'},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{})})
    if(!response.ok)throw Error(endpoint+' returned '+response.status)
    return response.json()
  }
  const managerReply=(t,note)=>({id:crypto.randomUUID(),thread:t.thread,category:t.category,rep:t.rep,
    code:t.code,visit:t.visit,revision:t.revision,change:'Reply',note})
  const size=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(300)}
  const snap=async(name)=>{const pic=await send('Page.captureScreenshot');fs.writeFileSync(name+'.png',Buffer.from(pic.data,'base64'))}
  const goto=async port=>{await send('Page.navigate',{url:'http://127.0.0.1:'+port});await sleep(500)}
  try{
    await send('Runtime.enable')
    await size(1380,920)
    await goto(8199);await wait('Open as')
    await ev(`(()=>{
      const original=window.fetch;
      window.overviewRequests=0;
      window.fetch=async (...args)=>{
        if(String(args[0]).startsWith('/api/overview')){
          window.overviewRequests++;
          if(window.overviewRequests===1){
            await new Promise(resolve=>setTimeout(resolve,5500));
            return new Response('<html>Function unavailable</html>',{status:503});
          }
        }
        return original(...args);
      };
    })()`)
    await click('.primary');await wait('Field inbox')
    if(await ev('window.overviewRequests')!==2)throw Error('Initial Manager load failed to recover with a single retry')
    await snap('wide');await size(390,844);await snap('mobile')
    console.log('width',await ev('document.body.scrollWidth'))
    await size(1360,900)
    await click('.bars button:first-child');await wait('Missed billers')
    await click('.item');await wait('Assign work')
    const code=await ev("(async()=>{const name=document.querySelector('dialog h2').textContent;const d=await(await fetch('/api/overview')).json();return d.shops.find(s=>s.name===name&&s.rep==='BDM003')?.code})()")
    if(!code)throw Error('Could not identify the selected Karur outlet')
    const outletName=await ev("document.querySelector('dialog h2').textContent")
    await fill('dialog textarea','Call and confirm owner availability')
    await click('dialog .primary');await wait('Saved')
    console.log('assignment saved')
    await click('dialog button[aria-label=Close]')
    await click('.logout');await wait('Open as')
    await goto(8198);await wait('Karur')
    await ev(`(()=>{
      const original=window.fetch;
      window.fieldPackRequests=0;
      window.fetch=(...args)=>{
        if(String(args[0]).startsWith('/api/field-pack')&&++window.fieldPackRequests===1){
          return Promise.resolve(new Response('<html>Function unavailable</html>',{status:503}));
        }
        return original(...args);
      };
    })()`)
    await ev("let inp=document.querySelector('select');inp.value='BDM003';inp.dispatchEvent(new Event('change',{bubbles:true}))")
    await wait('Open follow-ups')
    if(await ev('window.fieldPackRequests')!==2)throw Error('Initial BDM load failed to recover with a single retry')
    if(!await ev("document.querySelector('.calls .call')?.textContent.includes('Call and confirm owner availability')"))throw Error('Synced manager task missing from the beat preview')
    await click('.calls .call');await wait('Send response')
    await click('dialog button[aria-label=Close]')
    await click('nav button[aria-label=Activity]');await wait('Manager inbox');await click('.managerInbox button.call')
    await wait('Send response')
    await choose('dialog select','Acknowledge')
    await ev("document.querySelector('textarea').focus()")
    await send('Input.insertText',{text:'Owner available at noon'})
    await send('Network.enable')
    await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await click('dialog .primary');await wait('Offline')
    await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await ev("window.dispatchEvent(new Event('online'))")
    await wait('· Acknowledge')
    console.log('reply saved')
    const saved=await ev(`(async()=>{const started=new Date().toISOString();
      const pack=await(await fetch('/api/field-pack')).json();
      const pin=pack.shops.find(s=>s.code===${JSON.stringify(code)})?.pin;
      if(!pin)return false;
      return (await fetch('/api/sync',{
      method:'POST',headers:{'Content-Type':'application/json','X-Beatline':'1'},body:JSON.stringify({
        id:crypto.randomUUID(),actor:'BDM003',data:{kind:'visit',code:${JSON.stringify(code)},started,finished:started,
          outcome:'Owner',fix:{lat:pin[0]+133302/111195,lng:pin[1],accuracy:100000,captured:started},
          card:'fixture card',exception:'Missing pin',
          review:'Reviewed billing at the counter',blocker:'Low demand',no_order:'No stock needed'}
      })})).ok})()`)
    if(!saved)throw Error('Could not save visit fixture')
    await goto(8199);await wait('Open as');await click('.primary');await wait('Field inbox')
    await ev("[...document.querySelectorAll('.chips button')].find(b=>b.textContent==='Waiting on BDM').click()")
    await wait('Owner available at noon')
    if(!await ev('document.body.innerText.includes('+JSON.stringify(outletName)+')'))throw Error('wrong shop')
    console.log('manager received offline acknowledgement')
    await click('.item');await snap('drawer');await click('button[aria-label=Close]')
    await click('.workload button:first-of-type');await click('.item')
    await wait('Check GPS evidence')
    await size(320,760)
    await ev("[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Check GPS evidence').click()")
    await wait('Outside the expected area')
    const evidenceChecks=await ev(`(()=>{
      const comparison=document.querySelector('.gps-evidence');
      const report=document.querySelector('.visit-report');
      return {focused:document.activeElement?.textContent==='Location comparison', diagram:!!comparison.querySelector('svg[role=img]'),
        distance:comparison.innerText.includes('133.3 km'), separation:comparison.innerText.includes('33.3 km'),
        card:comparison.innerText.includes('Unregistered'), explanation:report.innerText.includes('BDM explanation'),
        decisionGated:!document.querySelector('.decision-panel select'),
        fits:document.querySelector('.drawer').scrollWidth<=document.querySelector('.detail-dialog').clientWidth}
    })()`)
    if(!Object.values(evidenceChecks).every(Boolean))throw Error('Location evidence checks: '+JSON.stringify(evidenceChecks))
    await ev("[...document.querySelectorAll('.gps-evidence button')].find(b=>b.textContent==='Continue to review decision').click()")
    if(!await ev("document.activeElement?.tagName==='SELECT' && [...document.activeElement.options].some(o=>o.value==='Accept exception')"))throw Error('GPS review did not open decision')
    await choose('.decision-panel select','Return report')
    await fill('dialog textarea','Revise the purchase comparison after confirming the earlier period.')
    await click('dialog .primary');await wait('Waiting on the BDM')
    const managerSession=await cookie(8199)
    const overview=()=>fixtureApi(8199,managerSession,'overview')
    const review=async()=>(await overview()).threads.find(t=>t.category==='Review'&&t.code===code)
    await goto(8198);await wait('My beat')
    await click('nav button[aria-label=Activity]');await wait('Manager inbox')
    await ev("[...document.querySelectorAll('.managerInbox .call')].find(b=>b.textContent.includes('Visit evidence')).click()")
    await wait('Send revision')
    if(!await ev("document.querySelector('dialog textarea:not([name])').value==='Reviewed billing at the counter'"))throw Error('Original report was not prefilled')
    await fixtureApi(8199,managerSession,'actions',managerReply(await review(),'Use the retailer’s June statement.'))
    await wait('Use the retailer’s June statement.')
    await fill('dialog textarea:not([name])','Revised comparison confirmed against June statement.')
    await fill('dialog textarea[name=note]','The owner supplied the June statement.')
    await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await click('dialog .primary');await wait('Response saved on this device.')
    await fixtureApi(8199,managerSession,'actions',managerReply(await review(),'Include the source in your response.'))
    await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await ev("window.dispatchEvent(new Event('online'))")
    await wait('Response needs attention')
    await ev("[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Edit saved response').click()")
    await wait('Send revision')
    if(!await ev("document.querySelector('dialog textarea:not([name])').value.includes('Revised comparison')"))throw Error('Offline correction draft was lost')
    await click('dialog .primary');await wait('· In progress')
    const fieldSession=await cookie(8198)
    await goto(8199);await wait('Field inbox')
    await click('.workload button:first-of-type');await click('.item');await wait('Revised comparison confirmed against June statement.')
    const returned=await review()
    await fixtureApi(8198,fieldSession,'sync',{id:crypto.randomUUID(),actor:returned.rep,
      data:{kind:'reply',thread:returned.thread,revision:returned.revision,change:'Reply',note:'I filed the retailer statement.'}})
    await wait('I filed the retailer statement.')
    await ev("[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Check GPS evidence').click()")
    await wait('Outside the expected area')
    await ev("[...document.querySelectorAll('.gps-evidence button')].find(b=>b.textContent==='Continue to review decision').click()")
    await choose('.decision-panel select','Accept exception')
    await fill('dialog textarea','Confirmed the counter with the owner.')
    await click('dialog .primary');await wait('Manager accepted')
    await click('dialog button[aria-label=Close]')
    await size(1360,900)
    console.log('GPS review, live messages in both open drawers, offline conflict recovery and structured resubmission passed')

    const clickText=async(selector,text)=>{await ev(`[...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(el=>el.textContent.trim().startsWith(${JSON.stringify(text)})).click()`);await sleep(260)}
    const assertFits=async label=>{
      const {actual,available}=await ev('({actual:document.documentElement.scrollWidth,available:innerWidth})')
      if(actual>available)throw Error(label+' overflows the viewport ('+actual+' > '+available+')')
    }
    await goto(8198);await wait('My beat');await size(320,760)
    await click('nav button[aria-label=Activity]')
    await clickText('[role=tab]','Visit history')
    await fill('input[aria-label="Search visit history"]','nonexistent outlet')
    await wait('No matching visits')
    await clickText('main button','Clear search')
    await click('main .directory .call');await wait('Request survey edit')
    await clickText('dialog button','Request survey edit')
    await fill('dialog textarea','Please let me correct the delivery answer.')
    await clickText('dialog button','Send edit request');await wait('Waiting for edit permission')
    await goto(8199);await wait('Field inbox')
    await clickText('#work .chips button','Open work');await wait('Survey edit request')
    await ev(`(()=>{const row=[...document.querySelectorAll('.work-outlet .item')].find(b=>b.textContent.includes('Survey edit request'));
      row.closest('details').open=true;row.click()})()`)
    await wait('Survey review · Edit requested')
    await clickText('.drawer-shortcuts button','Survey action')
    if(!await ev("document.activeElement===document.querySelector('.decision-panel select')"))throw Error('Survey shortcut did not focus the decision')
    await choose('.decision-panel select','Return report')
    await fill('dialog textarea','Update the delivery answer and resubmit the survey.')
    await click('dialog .decision-panel .primary');await wait('Waiting on the BDM')
    await goto(8198);await wait('My beat')
    await click('nav button[aria-label=Activity]');await clickText('[role=tab]','Visit history')
    await click('main .directory .call');await wait('Edit survey')
    await clickText('dialog button','Edit survey');await wait('Send revision')
    await fill('dialog textarea:not([name])','Revised survey after obtaining permission.')
    await fill('dialog textarea[name=note]','Delivery was confirmed by the retailer.')
    await click('dialog .primary');await wait('· In progress')
    const another=await fixtureApi(8198,fieldSession,'field-pack')
    const original=another.events.find(item=>item.data.kind==='visit')
    const started=new Date().toISOString()
    await fixtureApi(8198,fieldSession,'sync',{id:crypto.randomUUID(),actor:another.rep.code,data:{
      ...original.data,started,finished:started,fix:null}})
    await goto(8199);await wait('Field inbox')
    await clickText('#work .chips button','Survey duplicates')
    await wait('2 surveys')
    await clickText('.survey-cards button','Open survey')
    await choose('.decision-panel select','Archive survey')
    await fill('dialog textarea','Checked both visits and removed the repeat survey.')
    await click('dialog .decision-panel .primary');await wait('Survey archived')
    await click('dialog button[aria-label=Close]')
    await wait('No repeat surveys match this view.')
    await ev("document.querySelector('.survey-desk details summary').click()")
    await clickText('.survey-cards button','View and restore')
    await choose('.decision-panel select','Restore survey')
    await fill('dialog textarea','Restore after confirming it was a separate visit.')
    await click('dialog .decision-panel .primary');await wait('2 submissions')
    await click('dialog button[aria-label=Close]')
    await assertFits('Manager survey desk')
    console.log('Grouped follow-ups, survey edit approval, duplicate comparison, archive and restore passed')
    await size(1360,900)
    await goto(8198);await wait('Request cover')
    await size(390,844)
    await clickText('main button','Request cover');await wait('Choose outlets')
    await ev("document.querySelectorAll('.cover-option input')[0].click();document.querySelectorAll('.cover-option input')[1].click();document.querySelector('dialog textarea').focus()")
    await send('Input.insertText',{text:'Cover for supplier meeting'})
    if(!await ev("document.querySelector('dialog .sheet').scrollWidth <= document.querySelector('dialog').clientWidth"))throw Error('Mobile cover form overflow')
    await clickText('dialog button','Send cover request');await wait('Awaiting review')

    await goto(8199);await wait('Temporary cover')
    if(!await ev("[...document.querySelectorAll('#work .chips button')].slice(0,2).map(b=>b.textContent.trim()).join('|').startsWith('Open work|Temporary cover')"))throw Error('Cover did not move beside Open work')
    await clickText('#work .chips button','Temporary cover');await wait('Cover for supplier meeting')
    await click('.cover-queue-row');await wait('Outlet assignments')
    await clickText('.cover-edit-row button','Find nearby BDMs');await wait('View week beat')
    await clickText('.cover-candidate button','View week beat')
    if(!await ev("document.querySelectorAll('.cover-week tbody tr').length === 7"))throw Error('Weekly preview missing dates')
    if(!await ev("document.querySelector('.cover-review').scrollWidth <= document.querySelector('.cover-dialog').clientWidth"))throw Error('Mobile manager cover dialog overflow')
    await clickText('.cover-candidate button','Choose BDM')
    const recipient=await ev("document.querySelector('.cover-edit-row select').value")
    await click('.cover-bulk input')
    await ev(`{const select=document.querySelector('.cover-bulk select');select.value=${JSON.stringify(recipient)};select.dispatchEvent(new Event('change',{bubbles:true}))}`)
    await clickText('.cover-bulk button','Apply to selected')
    if(!await ev(`[...document.querySelectorAll('.cover-edit-row select')].every(s=>s.value===${JSON.stringify(recipient)})`))throw Error('Select all did not assign every outlet')
    await click('.cover-bulk input')
    await click('.cover-edit-row input')
    if(!await ev("document.querySelector('.cover-bulk input').indeterminate"))throw Error('Partial selection was not shown')
    await ev(`{const select=document.querySelector('.cover-bulk select');select.value=[...select.options].find(o=>o.value&&o.value!==${JSON.stringify(recipient)}).value;select.dispatchEvent(new Event('change',{bubbles:true}))}`)
    await clickText('.cover-bulk button','Apply to selected')
    if(!await ev(`{const [first,second]=document.querySelectorAll('.cover-edit-row select');first.value===${JSON.stringify(recipient)} && second.value!==first.value}`))throw Error('Bulk changes affected an unchecked outlet')
    await clickText('dialog button','Approve and assign')
    await clickText('.cover-tabs button','Approved');await wait('Cover for supplier meeting')
    await clickText('nav button','Monthly summary');await wait('Temporary cover assignments')
    if(!await ev("document.querySelectorAll('.monthly-report .report-table-wrap:last-child tbody tr').length >= 2"))throw Error('Cover assignments missing from monthly summary')
    await goto(8198);await wait('Your cover request was approved')
    await click('nav button[aria-label="Temporary cover"]');await wait('Approved')
    if(await ev("document.querySelectorAll('.cover-entry').length !== 1"))throw Error('The request appeared more than once')
    await click('button[aria-label=Profile]');await clickText('dialog button','Sign out');await wait('Choose your BDM account')
    await ev(`{const select=document.querySelector('select');select.value=${JSON.stringify(recipient)};select.dispatchEvent(new Event('change',{bubbles:true}))}`)
    await wait('was assigned to you')
    await click('nav button[aria-label=Outlets]');await clickText('.outlet-groups button','Temporary')
    await click('.directory .shopRow');await wait('Open six-month visit report')
    await clickText('dialog button','Open six-month visit report');await wait('Report month')
    await click('dialog button[aria-label=Close]');await click('button[aria-label^="Sync status"]')
    await clickText('dialog button','Sync now');await wait('Share location for cover planning?')
    await clickText('dialog button','Skip')
    if(await ev("document.querySelector('.cover-location') !== null"))throw Error('Location prompt was not skipped')
    console.log('multi-outlet cover approved in both UIs with mobile layout and weekly preview checked')

    await click('dialog button[aria-label=Close]')
    const coverSaved=await ev(`(async()=>{
      const pack=await (await fetch('/api/field-pack')).json()
      const shop=pack.shops.find(item=>item.cover)
      const started=new Date().toISOString()
      return !!shop && (await fetch('/api/sync',{method:'POST',
        headers:{'Content-Type':'application/json','X-Beatline':'1'},body:JSON.stringify({
          id:crypto.randomUUID(),actor:pack.rep.code,data:{kind:'visit',code:shop.code,started,finished:started,
            outcome:'Staff',exception:'GPS unavailable',review:'Reviewed billing',blocker:'Low demand',
            no_order:'No stock needed'}
        })})).ok
    })()`)
    if(!coverSaved)throw Error('Could not save the temporary cover conversation')
    await goto(8198);await wait('My beat')
    await click('nav button[aria-label="Temporary cover"]')
    await clickText('.cover-switch button','Assigned to me');await wait('Completed')
    await click('button[aria-label=Profile]');await clickText('dialog button','Sign out');await wait('Choose your BDM account')
    await ev("{const select=document.querySelector('select');select.value='BDM003';select.dispatchEvent(new Event('change',{bubbles:true}))}")
    await wait('My beat');await click('nav button[aria-label="Temporary cover"]')
    await clickText('.cover-switch button','My requests');await wait('1 of 2 outlets completed');await wait('Visited by')
    await click('button[aria-label=Profile]');await clickText('dialog button','Sign out');await wait('Choose your BDM account')
    await ev(`{const select=document.querySelector('select');select.value=${JSON.stringify(recipient)};select.dispatchEvent(new Event('change',{bubbles:true}))}`)
    await wait('My beat')
    console.log('completed cover shown for covering and requesting BDMs')

    await size(320,760)
    for(const [tab,heading] of [['My beat','beat'],['Outlets','My outlets'],
      ['Activity','Activity'],['Temporary cover','Assigned to me']]){
      await click('nav button[aria-label="'+tab+'"]');await wait(heading);await assertFits('BDM '+tab)
    }
    await click('nav button[aria-label="My beat"]');await clickText('main .heading button','Add stop')
    await wait('Shift, breaks and travel')
    if(!await ev("document.querySelector('dialog .sheet').scrollWidth <= document.querySelector('dialog').clientWidth"))throw Error('Beat editor overflow')
    await click('dialog button[aria-label=Close]')
    await click('nav button[aria-label=Outlets]');await clickText('.outlet-groups button','Temporary')
    await click('.directory .shopRow');await clickText('dialog button','Start visit')
    await wait('Visit outcome')
    if(!await ev("document.querySelector('dialog .sheet').scrollWidth <= document.querySelector('dialog').clientWidth"))throw Error('Visit form overflow')
    if(!await ev(`(()=>{const scanner=document.querySelector('.evidence-scan input');scanner.focus();
      return scanner===document.activeElement&&getComputedStyle(scanner.closest('label')).outlineStyle==='solid'})()`))throw Error('Shop-card scanner lacks a visible keyboard focus target')

    await ev("window.confirm=()=>true")
    await clickText('dialog button','Discard draft')
    await clickText('.outlet-groups button','My outlets')
    const liveShop=await ev(`(async()=>{
      const pack=await (await fetch('/api/field-pack')).json()
      const own=pack.shops.filter(s=>!s.cover)
      return own.find(s=>s.pin&&s.eligible&&own.filter(other=>other.name===s.name).length===1)
    })()`)
    if(!liveShop)throw Error('No pinned outlet available for live check-in')
    await ev(`Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:callback=>callback({
      coords:{latitude:${liveShop.pin[0]+12/111195},longitude:${liveShop.pin[1]},accuracy:100}, timestamp:Date.now()
    })}})`)
    await clickText('.directory .shopRow',liveShop.name)
    await clickText('dialog button','Start visit');await wait('Visit outcome')
    await ev(`{
      const fetchBeforeCheckIn=window.fetch
      window.fetch=async (...args)=>{
        const result=await fetchBeforeCheckIn(...args)
        if(args[0]==='/api/live-check-in')window.checkInStatus=result.status
        return result
      }
    }`)
    await wait('Outlet number '+liveShop.code)
    await fill('input[aria-label="Counter card"]','9837488')
    await wait('The entered shop code does not match this counter.')
    if(await ev('window.checkInStatus')!==422)throw Error('The unregistered number did not return a code mismatch')
    await fill('input[aria-label="Counter card"]',liveShop.code)
    await wait('Location shared with Manager')
    if(await ev('window.checkInStatus')!==200)throw Error('Entering the shop code did not publish the background reading')
    if(await ev("document.querySelector('.evidence').innerText.includes('GPS uncertain')"))throw Error('Live check-in displayed the Manager GPS assessment to the BDM')
    const revisionSession=await cookie(8198)
    const revisionPack=await fixtureApi(8198,revisionSession,'field-pack')
    const secondStop=revisionPack.shops.find(s=>!s.cover&&s.eligible&&s.name!==liveShop.name)
    if(!secondStop)throw Error('No second outlet available for the beat revision')
    const blankDays=Object.fromEntries(Object.keys(revisionPack.days).map(day=>[day,[]]))
    const beat={kind:'beat',week:revisionPack.week,revision:revisionPack.revision}
    const saveBeat=(days,reason,revision)=>fixtureApi(8198,revisionSession,'sync',{
      id:crypto.randomUUID(),actor:revisionPack.rep.code,data:{...beat,days,reason,revision}
    })
    const originalBeat=await saveBeat({...blankDays,[revisionPack.today]:[liveShop.code,secondStop.code]},
      'Prepare the counter visits',beat.revision)
    const revisionReason='Visit the second outlet first because the first owner is available later'
    await saveBeat({...blankDays,[revisionPack.today]:[secondStop.code,liveShop.code]},
      revisionReason,originalBeat.result.revision)
    await size(1360,900)
    await goto(8199);await wait('Field inbox')
    await clickText('nav button','Daily beats');await wait('1 checked in')
    await click('.live-stop');await wait('Live check-in')
    await wait('GPS uncertain')
    await clickText('.live-dialog button','Find diff')
    await wait('12 m straight-line distance')
    await size(320,760)
    if(!await ev("document.querySelector('.live-dialog').scrollWidth<=document.querySelector('.live-dialog').clientWidth"))throw Error('Live comparison dialog overflow')
    console.log('Entering the BDM shop code quietly shared weak GPS and the correct distance to Manager Daily beats')

    await click('dialog button[aria-label="Close live check-in"]')
    const revisionLabel='Beat revisions for '+revisionPack.rep.name
    const revisionRegion=`[...document.querySelectorAll('.revision-history')].find(el=>el.getAttribute('aria-label')===${JSON.stringify(revisionLabel)})`
    await ev(`(${revisionRegion}).closest('details').querySelector('summary').click()`)
    await wait(revisionReason)
    for(const width of [320,900,1360]){
      await size(width,860)
      if(!await ev(`(()=>{
        const region=${revisionRegion}
        const row=[...region.querySelectorAll('tbody tr')].at(-1)
        const firstStop=label=>row.querySelector('[data-label="'+label+'"] li:first-child')?.textContent
        return region.scrollWidth<=region.clientWidth && row.scrollWidth<=row.clientWidth &&
          row.querySelector('time').textContent.endsWith('IST') &&
          firstStop('Previous stops')===${JSON.stringify(liveShop.name)} &&
          firstStop('Revised stops')===${JSON.stringify(secondStop.name)}
      })()`))throw Error('Beat revision is crowded or missing the stop order at '+width+'px')
      await assertFits('Manager beat revisions')
    }
    console.log('Beat revisions show the reason, IST time and before/after stop order without horizontal overflow')

    await size(1360,900)
    await goto(8199);await wait('Field inbox')
    await clickText('nav button','Coverage')
    const hover=await ev(`(()=>{const tile=[...document.querySelectorAll('.stats button')].find(b=>b.textContent.startsWith('Historical reach'));
      tile.click();const r=tile.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...hover})
    if(!await ev(`(()=>{const tile=document.querySelector('.stats button[aria-pressed=true]');
      return tile.matches(':hover') && tile.textContent.startsWith('Historical reach') &&
        getComputedStyle(tile).backgroundColor==='rgb(19, 62, 172)' &&
        getComputedStyle(tile.querySelector('b')).backgroundColor==='rgba(0, 0, 0, 0)' &&
        getComputedStyle(tile.querySelector('b')).color==='rgb(255, 255, 255)'})()`))throw Error('Selected summary tile lost contrast on hover')
    await snap('coverage-selected-hover')
    await size(320,760)
    for(const [tab,heading] of [['Needs action','Field inbox'],['Daily beats','Team refresh'],['Coverage','Historical reach'],
      ['Visits','Submissions'],['Commercial','Orders'],['Monthly summary','Temporary cover assignments']]){
      await click('button[aria-label="Open sections menu"]')
      await clickText('.nav-drawer button',tab);await wait(heading);await assertFits('Manager '+tab)
    }
    if(!await ev(`(()=>{const report=document.querySelector('[aria-label="Monthly visit reports"]');
      const date=report.querySelector('[data-label="Visit date"]');
      return report.scrollWidth<=report.clientWidth && getComputedStyle(date,'::before').content.includes('Visit date')})()`)){
      throw Error('Monthly report still requires side-to-side scrolling on a phone')
    }
    console.log('all primary screens fit at 320px and selected summary stays readable on hover')
  }finally{ws.send(JSON.stringify({id:++id,method:'Browser.close'}));ws.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{setTimeout(()=>{chrome.kill();process.exit()},1000)})
