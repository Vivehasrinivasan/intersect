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
    const code=await ev("document.querySelector('.drawer .spread span').textContent.split(' · ').at(-1)")
    await ev("document.querySelector('textarea').value='Call and confirm owner availability'")
    await click('dialog .primary');await wait('Saved')
    console.log('assignment saved')
    await click('.logout');await wait('Open as')
    await goto(8198);await wait('Karur')
    await ev("let inp=document.querySelector('select');inp.value='BDM003';inp.dispatchEvent(new Event('change',{bubbles:true}))")
    await wait('My beat')
    await click('nav button:nth-child(3)');await wait('Manager inbox');await click('.managerInbox button')
    await wait('Send response')
    await ev("document.querySelector('textarea').focus()")
    await send('Input.insertText',{text:'Owner available at noon'})
    await send('Network.enable')
    await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await click('dialog .primary');await wait('Offline')
    await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await ev("window.dispatchEvent(new Event('online'))")
    await wait('Acknowledged')
    console.log('reply saved')
    await goto(8199);await wait('Open as');await click('.primary');await wait('Owner available at noon')
    if(!await ev('document.body.innerText.includes('+JSON.stringify(code)+')'))throw Error('wrong shop')
    console.log('manager received offline acknowledgement')
    await click('.item');await snap('drawer')
  }finally{ws.send(JSON.stringify({id:++id,method:'Browser.close'}));ws.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{setTimeout(()=>{chrome.kill();process.exit()},1000)})
