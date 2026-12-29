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
  const size=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(300)}
  const snap=async(name)=>{const pic=await send('Page.captureScreenshot');fs.writeFileSync(name+'.png',Buffer.from(pic.data,'base64'))}
  const goto=async port=>{await send('Page.navigate',{url:'http://127.0.0.1:'+port});await sleep(500)}
  try{
    await send('Runtime.enable')
    await size(1380,920)
    await goto(8199);await wait('Open as');await click('.primary');await wait('Field inbox')
    await snap('wide');await size(390,844);await snap('mobile')
    console.log('width',await ev('document.body.scrollWidth'))
    await size(1360,900)
    await click('.bars button:first-child');await wait('Missed billers')
    await click('.item');await wait('Assign work')
    const code=await ev("(async()=>{const name=document.querySelector('dialog h2').textContent;const d=await(await fetch('/api/overview')).json();return d.shops.find(s=>s.name===name&&s.rep==='BDM003')?.code})()")
    if(!code)throw Error('Could not identify the selected Karur outlet')
    const outletName=await ev("document.querySelector('dialog h2').textContent")
    await ev("document.querySelector('textarea').value='Call and confirm owner availability'")
    await click('dialog .primary');await wait('Saved')
    console.log('assignment saved')
    await click('.logout');await wait('Open as')
    await goto(8198);await wait('Karur')
    await ev("let inp=document.querySelector('select');inp.value='BDM003';inp.dispatchEvent(new Event('change',{bubbles:true}))")
    await wait('My beat')
    await click('nav button:nth-child(3)');await wait('Manager inbox');await click('.managerInbox button')
    await wait('Send response')
    await ev("{const response=document.querySelector('select[aria-label=Response]');response.value='Acknowledge';response.dispatchEvent(new Event('change',{bubbles:true}))}")
    await ev("document.querySelector('textarea').focus()")
    await send('Input.insertText',{text:'Owner available at noon'})
    await send('Network.enable')
    await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await click('dialog .primary');await wait('Offline')
    await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await ev("window.dispatchEvent(new Event('online'))")
    await wait('Acknowledged')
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
    if(!await ev(`(()=>{
      const comparison=document.querySelector('.gps-evidence');
      const report=document.querySelector('.visit-report');
      return document.activeElement?.textContent==='Location comparison' && comparison.querySelector('svg[role=img]') &&
        comparison.innerText.includes('133.3 km') && comparison.innerText.includes('33.3 km') &&
        comparison.innerText.includes('Unregistered') && report.innerText.includes('BDM explanation') &&
        !document.querySelector('.decision-panel select') &&
        document.querySelector('.drawer').scrollWidth<=document.querySelector('dialog').clientWidth
    })()`))throw Error('Location evidence is missing, clipped, or the decision opened before the comparison')
    await ev("[...document.querySelectorAll('.gps-evidence button')].find(b=>b.textContent==='Continue to review decision').click()")
    if(!await ev("document.activeElement?.tagName==='SELECT' && [...document.activeElement.options].some(o=>o.value==='Accept exception')"))throw Error('GPS review did not open decision')
    await ev("{const decision=document.activeElement;decision.value='Accept exception';decision.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('dialog textarea').value='Confirmed the counter with the owner.'}")
    await click('dialog .primary');await wait('No evidence reviews need your decision')
    await size(1360,900)
    console.log('manager compared both points and accuracy at 320px before accepting the exception')

    const clickText=async(selector,text)=>{await ev(`[...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(el=>el.textContent.trim().startsWith(${JSON.stringify(text)})).click()`);await sleep(260)}
    const assertFits=async label=>{
      const {actual,available}=await ev('({actual:document.documentElement.scrollWidth,available:innerWidth})')
      if(actual>available)throw Error(label+' overflows the viewport ('+actual+' > '+available+')')
    }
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
    await clickText('nav button:nth-child(5)','Cover');await wait('Approved')
    if(await ev("document.querySelectorAll('.cover-entry').length !== 1"))throw Error('The request appeared more than once')
    await click('button[aria-label=Profile]');await clickText('dialog button','Sign out');await wait('Choose your BDM account')
    await ev(`{const select=document.querySelector('select');select.value=${JSON.stringify(recipient)};select.dispatchEvent(new Event('change',{bubbles:true}))}`)
    await wait('was assigned to you')
    await click('nav button[aria-label=Outlets]');await clickText('.outlet-groups button','Temporary')
    await click('.directory .shopRow');await wait('Open six-month visit report')
    await clickText('dialog button','Open six-month visit report');await wait('Report month')
    await click('dialog button[aria-label=Close]');await click('button[aria-label="Sync status"]')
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
    for(const [tab,heading] of [['My beat','beat'],['Outlets','My outlets'],['Follow-ups','Follow-ups'],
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
      await clickText('nav button',tab);await wait(heading);await assertFits('Manager '+tab)
    }
    console.log('all primary screens fit at 320px and selected summary stays readable on hover')
  }finally{ws.send(JSON.stringify({id:++id,method:'Browser.close'}));ws.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{setTimeout(()=>{chrome.kill();process.exit()},1000)})
