// Real WebGL review for weather, technical rapids, hazards, and responsive HUD.
// Uses the runner's Chrome and Node's native DevTools WebSocket; no npm package.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { findReviewBrowser, readReviewDebugPort } from './review-browser.mjs';

const output=resolve('wildwater-review-output'),port=4184,origin=`http://127.0.0.1:${port}`;
const scenarios=[
  {name:'clear',view:'clear',quality:'high',weather:'clear',grade:2},
  {name:'rain',view:'rain',quality:'high',weather:'rain',grade:2},
  {name:'fog',view:'fog',quality:'high',weather:'fog',grade:3},
  {name:'storm',view:'storm',quality:'high',weather:'storm',grade:4},
  {name:'class-v',view:'severe',quality:'high',weather:'fog',grade:5},
  {name:'storm-balanced',view:'storm',quality:'balanced',weather:'storm',grade:4},
  {name:'storm-low',view:'storm',quality:'low',weather:'storm',grade:4},
  {name:'mobile-storm',view:'storm',quality:'low',weather:'storm',grade:4,mobile:true,width:390,height:844},
  {name:'mobile-stormline-trial',view:'storm',quality:'low',weather:'storm',grade:4,mobile:true,width:390,height:844,trial:'stormline-er2'},
  {name:'small-phone-stormline-trial',view:'storm',quality:'low',weather:'storm',grade:4,mobile:true,width:360,height:640,trial:'stormline-er2'},
  {name:'landscape-stormline-trial',view:'storm',quality:'low',weather:'storm',grade:4,mobile:true,width:844,height:390,trial:'stormline-er2'},
];
const deadline=Date.now()+9*60*1000,errors=[],results=[],pending=new Map();
let server,chrome,ws,profile,browser='',stage='startup',nextId=0,serverOutput='',chromeOutput='',processError=null;
let serverExit=null,chromeExit=null,socketClosed=false;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function health(){
  if(processError)throw processError;
  if(serverExit)throw Error('Vite exited: '+JSON.stringify(serverExit));
  if(chromeExit)throw Error('Chrome exited: '+JSON.stringify(chromeExit));
  if(socketClosed)throw Error('DevTools closed at '+stage);
  if(errors.length)throw Error(stage+': '+JSON.stringify(errors));
  if(Date.now()>deadline)throw Error('Overall review deadline exceeded at '+stage);
}
async function until(predicate,timeout,label){
  const end=Math.min(deadline,Date.now()+timeout);let last;
  while(Date.now()<end){
    health();try{const value=await predicate();if(value)return value;}catch(error){last=error;}health();await delay(200);
  }
  throw Error('Timed out waiting for '+label+(last?': '+last.message:''));
}
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    if(ws?.readyState!==WebSocket.OPEN)return reject(Error('Browser unavailable: '+method));
    const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error('DevTools timeout: '+method));},Math.max(1,Math.min(60000,deadline-Date.now())));
    pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression){
  const response=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(response.exceptionDetails)throw Error(response.exceptionDetails.exception?.description||response.exceptionDetails.text);
  return response.result?.value;
}
async function summary(passed,error=null){
  await writeFile(join(output,'summary.json'),JSON.stringify({passed,browser,stage,scenarios:scenarios.map(s=>s.name),results,errors,error,serverOutput,chromeOutput},null,2));
}
try{
  await mkdir(output,{recursive:true});profile=await mkdtemp(join(output,'.browser-'));
  browser=await findReviewBrowser();console.log('WILDWATER_BROWSER '+browser);
  server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{serverOutput=(serverOutput+data).slice(-4000);});
  server.on('error',error=>{processError=error;});server.on('exit',(code,signal)=>{serverExit={code,signal};});
  await until(async()=> (await fetch(origin+'/tools/wildwater-review.html',{signal:AbortSignal.timeout(5000)})).ok,20000,'Vite');
  chrome=spawn(browser,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','pipe','pipe']});
  for(const stream of [chrome.stdout,chrome.stderr])stream.on('data',data=>{chromeOutput=(chromeOutput+data).slice(-5000);});
  chrome.on('error',error=>{processError=error;});chrome.on('exit',(code,signal)=>{chromeExit={code,signal};});
  const debugPort=await until(()=>readReviewDebugPort(profile),45000,'Chrome debugging port');
  const target=await until(async()=>{
    const response=await fetch(`http://127.0.0.1:${debugPort}/json/list`,{signal:AbortSignal.timeout(5000)});
    return response.ok?(await response.json()).find(tab=>tab.type==='page'):null;
  },15000,'page target');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome connection timeout')),15000);
    ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
    ws.addEventListener('error',error=>{clearTimeout(timer);reject(error);},{once:true});
  });
  ws.addEventListener('close',()=>{
    socketClosed=true;for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error('DevTools closed'));}pending.clear();
  });
  ws.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.id&&pending.has(message.id)){
      const {resolve,reject,timer}=pending.get(message.id);clearTimeout(timer);pending.delete(message.id);
      if(message.error)reject(Error(JSON.stringify(message.error)));else resolve(message.result);
    }
    if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);
    if(message.method==='Runtime.consoleAPICalled'&&message.params.type==='error')errors.push(message.params.args.map(arg=>arg.value??arg.description??'').join(' '));
    if(message.method==='Log.entryAdded'&&message.params.entry.level==='error')errors.push(message.params.entry.text);
  });
  await send('Runtime.enable');await send('Page.enable');await send('Log.enable');
  for(const scenario of scenarios){
    stage=scenario.name;health();
    const width=scenario.width||1440,height=scenario.height||900;
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:Boolean(scenario.mobile)});
    await send('Emulation.setTouchEmulationEnabled',{enabled:Boolean(scenario.mobile),maxTouchPoints:1});
    const query=new URLSearchParams({view:scenario.view,quality:scenario.quality,shot:scenario.name});if(scenario.trial)query.set('trial',scenario.trial);
    await send('Page.navigate',{url:origin+'/tools/wildwater-review.html?'+query});
    const result=await until(async()=>{
      const current=await evaluate('window.__wildwaterReview||null');
      if(current?.errors?.length)throw Error(JSON.stringify(current.errors));
      return current?.ready&&current.view===scenario.view&&current.quality===scenario.quality&&current.shot===scenario.name?current:null;
    },75000,scenario.name+' render');
    assert.equal(result.weather,scenario.weather);assert.equal(result.grade,scenario.grade);
    assert.equal(result.trialId,scenario.trial??null);
    assert.ok(result.triangles>0&&result.drawCalls>0,'Frame must contain real geometry');
    assert.ok(result.rapidSurfaces>=1&&result.rapidSurfaces<=6,'Rapid streaming must remain bounded');
    assert.ok(result.rainSegments>=0&&result.rainSegments<=(scenario.quality==='low'?280:scenario.quality==='balanced'?650:1100),'Rain pool budget');
    if(scenario.weather==='rain'||scenario.weather==='storm')assert.ok(result.rainSegments>100,'Rain must be rendered');
    assert.equal(result.horizontalOverflow,false,'Responsive layout must fit viewport');
    assert.ok(result.conditions&&result.conditions.x>=0&&result.conditions.y>=0&&result.conditions.right<=width+1&&result.conditions.bottom<=height+1,'Weather HUD must fit viewport');
    assert.ok(result.scout&&result.scoutMap&&result.scoutMap.width>=75,'Scout chart must stay readable at every tested size');
    assert.equal(result.reviewNavigation,null,'Review controls must not obscure game captures');
    assert.equal(result.rapidCue,null,'Do not show competing rapid instructions alongside the scout');
    assert.equal(result.rapidLine,null,'Do not duplicate directional instructions');
    assert.ok(result.scoutObjects>0&&result.scoutBoat===1&&result.scoutCue&&result.scoutRange,'Scout must render real course objects, one kayak and a cue');
    assert.ok(result.scout.right<=width+1&&result.scout.bottom<=height+1,'Scout must fit viewport');
    assert.ok(result.conditions.bottom<=result.hudBottom.y+1,'Conditions must not overlap lower instruments');
    if(scenario.trial)assert.ok(result.trialHUD&&result.trialHUD.x>=0&&result.trialHUD.y>=0&&result.trialHUD.right<=width+1&&result.trialHUD.bottom<=height+1,'Trial HUD must fit viewport');
    if(scenario.mobile&&height>width){
      assert.ok(result.conditions.y>=result.headerBottom+5,'River panel must clear the real header bounds');
      if(scenario.trial){
        assert.ok(result.trialHUD.y>=result.headerBottom+5,'Trial objective must clear the header');
        assert.ok(result.conditions.y>=result.trialHUD.bottom+5,'River panel must clear the trial objective');
      }
    }
    health();
    const capture=await send('Page.captureScreenshot',{format:'png',fromSurface:true});
    await writeFile(join(output,scenario.name+'.png'),Buffer.from(capture.data,'base64'));
    const preview=await send('Page.captureScreenshot',{format:'jpeg',quality:55,fromSurface:true,clip:{x:0,y:0,width,height,scale:.6}});
    console.log('::group::Wildwater '+scenario.name+' preview');
    for(let offset=0;offset<preview.data.length;offset+=3500)console.log('WILDWATER_JPEG '+scenario.name+' '+preview.data.slice(offset,offset+3500));
    console.log('::endgroup::');
    if(scenario.name==='small-phone-stormline-trial'){
      await evaluate('window.__wildwaterHudReview.showFeedback();true');
      const hit=await evaluate('window.__wildwaterReview');
      assert.equal(hit.noticeText,'Rock impact','A score event must not overwrite a damage notice');
      assert.ok(hit.notice&&hit.feedback.bottom<=hit.hudBottom.y&&hit.feedback.y>=hit.conditions.bottom,'Damage notice must fit the free HUD lane');
      assert.equal(hit.sighting,null,'Small-screen feedback must not stack over the river');
      await writeFile(join(output,'small-phone-damage.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',fromSurface:true})).data,'base64'));
      await evaluate('window.__wildwaterHudReview.clearNotice();true');
      const sighting=await evaluate('window.__wildwaterReview');
      assert.ok(sighting.sighting&&sighting.feedback.bottom<=sighting.hudBottom.y&&sighting.feedback.y>=sighting.conditions.bottom,'The sighting returns in the same lane');
      await writeFile(join(output,'small-phone-sighting.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',fromSurface:true})).data,'base64'));
      await evaluate('window.__wildwaterHudReview.clearFeedback();true');
      const toggleScout=async()=>evaluate(`document.querySelector('.hud-pause').click();document.querySelector('.paused-screen [data-action="settings"]').click();document.querySelector('#scout-setting').click();document.querySelector('#settings-dialog [data-action="close"]').click();document.querySelector('.paused-screen [data-action="resume"]').click();true`);
      await toggleScout();
      const off=await evaluate('window.__wildwaterReview');
      assert.equal(off.scout,null,'Scout preference must hide the chart');
      assert.ok(off.rapidLine&&off.rapidCue,'Disabling scout must restore normal rapid guidance');
      await toggleScout();
      const on=await evaluate('window.__wildwaterReview');
      assert.ok(on.scout&&on.scoutObjects>0,'Re-enabling scout must restore the live chart');
    }
    // Pause/resume through the actual public HUD controls. Neither renderer nor
    // weather time may advance while that snapshot is paused.
    await evaluate("document.querySelector('[data-action=\"pause\"]').click();true");
    const paused=await evaluate('window.__wildwaterReview');
    assert.equal(paused.screen,'paused');
    assert.equal(paused.elapsed,result.elapsed);assert.equal(paused.weatherClock,result.weatherClock);assert.equal(paused.renderClock,result.renderClock);
    await evaluate("document.querySelector('[data-action=\"resume\"]').click();true");
    const resumed=await evaluate('window.__wildwaterReview');assert.equal(resumed.screen,'playing');
    results.push({name:scenario.name,viewport:{width,height},...result,pauseFreeze:true});
    await summary(false);console.log('WILDWATER_RENDER '+JSON.stringify(results.at(-1)));
  }
  const types=new Set(results.flatMap(result=>result.types));
  for(const type of ['strainer','sweeper','whirlpool','wave'])assert.ok(types.has(type),'Review must compile/render '+type);
  stage='complete';health();await summary(true);
}catch(error){
  console.error(error);process.exitCode=1;await summary(false,String(error.stack||error)).catch(()=>{});
}finally{
  ws?.close();chrome?.kill();server?.kill();await delay(250);
  if(profile)await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}
