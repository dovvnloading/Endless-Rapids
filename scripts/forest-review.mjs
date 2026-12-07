// Run against the real WebGL renderer without additional npm dependencies.
// Chrome/Chromium is required (preinstalled on GitHub's Ubuntu runners).
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findReviewBrowser, readReviewDebugPort } from './review-browser.mjs';

const waterReview=process.argv.includes('--water');
const horizonReview=process.argv.includes('--horizon');
const groundReview=process.argv.includes('--ground');
const review=groundReview?'ground':horizonReview?'horizon':waterReview?'water':'forest',views=groundReview?['alpine','rock','shore','forest','meadow','roots','litter','gorge','amber','balanced','low','seam']:horizonReview?['alpine','gorge','amber','massif','panorama','sky','cirrus','weather','balanced','low','depth','transmittance','clear','motion']:waterReview?['calm','rapids','breaker','shallows','shore','eddy','turn','balanced','low']:['gallery','river','amber'];
const output=review+'-review-output',page='/tools/'+review+'-review.html',readyKey=groundReview?'__groundReview':horizonReview?'__horizonReview':waterReview?'__waterReview':'__forestReview';
const port=4176,profile=await mkdtemp(join(tmpdir(),'rapids-'+review+'-'));
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe']});
let chrome,ws,chromeOutput='',serverOutput='',browser='',stage='startup';
let processError=null,serverExit=null,chromeExit=null,socketClosed=false;
const errors=[],pending=new Map(),results=[];
for(const stream of [server.stdout,server.stderr])stream.on('data',d=>{serverOutput=(serverOutput+d).slice(-6000);});
server.on('error',err=>{processError=err;});server.on('exit',(code,signal)=>{serverExit={code,signal};});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function checkHealth(){
  if(processError)throw processError;
  if(serverExit)throw Error('Vite stopped: '+JSON.stringify(serverExit));
  if(chromeExit)throw Error('Chrome stopped: '+JSON.stringify(chromeExit));
  if(socketClosed)throw Error('DevTools connection closed at '+stage);
  if(errors.length)throw Error(stage+': '+JSON.stringify(errors));
}
async function until(fn,ms,label){
  const end=Date.now()+ms;let lastError;
  while(Date.now()<end){
    checkHealth();let value;
    try{value=await fn();}catch(error){lastError=error;}
    checkHealth();if(value)return value;
    await delay(200);
  }
  throw Error('Timed out waiting for '+label+(lastError?': '+lastError.message:''));
}
try{
  await mkdir(output,{recursive:true});
  await until(async()=> (await fetch('http://127.0.0.1:'+port+page,{signal:AbortSignal.timeout(5000)})).ok,20000,'Vite');
  browser=await findReviewBrowser();console.log('REVIEW_BROWSER '+browser);
  chrome=spawn(browser,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','pipe','pipe']});
  for(const stream of [chrome.stdout,chrome.stderr])stream.on('data',d=>{chromeOutput=(chromeOutput+d).slice(-5000);});
  chrome.on('error',err=>{processError=err;});chrome.on('exit',(code,signal)=>{chromeExit={code,signal};});
  const debugPort=await until(()=>readReviewDebugPort(profile),60000,'Chrome debugging port');
  const tabs=await until(async()=>{
    const r=await fetch('http://127.0.0.1:'+debugPort+'/json/list',{signal:AbortSignal.timeout(5000)});
    if(!r.ok)return null;const tabs=await r.json();return tabs.some(t=>t.type==='page')?tabs:null;
  },15000,'Chrome page target');
  const tab=tabs.find(t=>t.type==='page');if(!tab)throw Error('No browser page');
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome connection timed out')),15000);
    ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
    ws.addEventListener('error',err=>{clearTimeout(timer);reject(err);},{once:true});
  });
  ws.addEventListener('close',()=>{
    socketClosed=true;
    for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error('DevTools connection closed'));}
    pending.clear();
  });
  let nextId=0;
  ws.addEventListener('message',event=>{
    const msg=JSON.parse(event.data);
    if(msg.id&&pending.has(msg.id)){const {resolve,reject,timer}=pending.get(msg.id);clearTimeout(timer);pending.delete(msg.id);if(msg.error)reject(Error(JSON.stringify(msg.error)));else resolve(msg.result);}
    if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
    if(msg.method==='Runtime.consoleAPICalled'&&msg.params.type==='error')errors.push(msg.params.args.map(a=>a.value??a.description??'').join(' '));
  });
  function send(method,params={},timeout=90000){
    return new Promise((resolve,reject)=>{
      if(ws?.readyState!==WebSocket.OPEN)return reject(Error('Browser unavailable: '+method));
      const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout at '+stage+': '+method));},timeout);
      pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));
    });
  }
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  for(const view of views){
    stage=view;errors.length=0;checkHealth();
    await send('Page.navigate',{url:'http://127.0.0.1:'+port+page+'?view='+view});
    const result=await until(async()=>{
      const r=await send('Runtime.evaluate',{expression:'JSON.stringify(window['+JSON.stringify(readyKey)+']||null)',returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      const value=JSON.parse(r.result?.value||'null');
      return value?.view===view||value?.error?value:null;
    },90000,view+' render');
    if(!result.ready||errors.length)throw Error(view+': '+JSON.stringify({result,errors}));
    if(!Number.isFinite(result.triangles)||result.triangles<=0)throw Error(view+' rendered no triangles');
    if(groundReview){
      if(!result.sharedBed||result.grassCount<1||result.grassTriangles>123840||result.rootTriangles>6912||(view==='low'&&result.rootCount!==0)||(view!=='low'&&result.rootCount<1))throw Error('Ecology material/geometry invariant failed: '+JSON.stringify(result));
      if(result.boulderCount<1||result.boulderCount>8||result.boulderTriangles>2100)throw Error('Boulder geometry budget exceeded: '+JSON.stringify(result));
      if(result.bump!==(view!=='low'))throw Error('Incorrect ground bump quality: '+JSON.stringify(result));
      if(result.scatterBatches<3||result.scatterBatches>6||result.scatterInstances<=0||result.scatterTriangles>50000)throw Error('Ground detail budget/coverage failed: '+JSON.stringify(result));
    }
    if(waterReview){
      if(result.reflection!==(view==='low'?0:1))throw Error('Unexpected reflection mode: '+JSON.stringify(result));
      if(!Number.isInteger(result.crestCount)||result.crestCount<=0)throw Error('Missing 3D whitewater in '+view);
      if(!Number.isInteger(result.foamRibbonCount)||result.foamRibbonCount<=0)throw Error('Missing flow-bound foam ribbons');
      if(!Number.isInteger(result.bankRibbonCount)||result.bankRibbonCount<=0)throw Error('Missing shoreline swash');
      if(!Number.isInteger(result.eddyRibbonCount)||(view==='eddy'&&result.eddyRibbonCount<2))throw Error('Missing rock-lee eddies in '+view);
      if(result.foamRibbonCount>112)throw Error('Foam instance budget exceeded');
      if(!Number.isInteger(result.reflectionCaptures))throw Error('Missing reflection diagnostics');
      if(view==='low'&&result.reflectionCaptures!==0)throw Error('Low quality must skip planar reflections');
      if(view==='balanced'&&result.reflectionCaptures>2)throw Error('Balanced reflection caching regressed');
      if(view!=='balanced'&&view!=='low'&&result.reflectionCaptures>3)throw Error('High reflection caching regressed');
    }
    if(horizonReview){
      if(!Number.isInteger(result.horizonChunks)||result.horizonChunks<30||result.horizonChunks>42)throw Error('Invalid horizon coverage: '+JSON.stringify(result));
      if(!result.weatherShared||result.weatherQuality!==(view==='low'?0:view==='balanced'?1:2)||result.massifQuality!==result.weatherQuality)throw Error('Shared weather/quality invariant failed: '+JSON.stringify(result));
      if(result.groveCount>1440||result.groveCount<1||result.mountainTriangles>180000||result.snowVertices<100||result.forestVertices<100||result.peakHeight<220)throw Error('Mountain geometry/material coverage invariant failed: '+JSON.stringify(result));
      if(view==='weather'&&result.weatherShift<.025)throw Error('Weather did not advect: '+JSON.stringify(result));
      if(result.mountainRegions!==10||!result.contiguous||!result.anchored)throw Error('Horizon streaming invariant failed: '+JSON.stringify(result));
      if(result.mode!==(['depth','transmittance','clear'].includes(view)?view:'beauty'))throw Error('Unexpected diagnostic mode');
      if(view==='motion'&&result.crossings<3)throw Error('Motion did not exercise multiple chunk boundaries');
    }
    const screenshot=await send('Page.captureScreenshot',{format:'png',fromSurface:true});
    if(errors.length)throw Error(view+': '+JSON.stringify(errors));
    await writeFile(output+'/'+view+'.png',Buffer.from(screenshot.data,'base64'));
    results.push(result);
    console.log(review.toUpperCase()+'_RENDER '+JSON.stringify(result));
    {
      const jpeg=await send('Page.captureScreenshot',{format:'jpeg',quality:64,fromSurface:true,clip:{x:0,y:0,width:1440,height:900,scale:.7}});
      // Small encoded preview enables visual inspection from the CI record.
      console.log('::group::'+review+' '+view+' preview');
      for(let i=0;i<jpeg.data.length;i+=3500)console.log(review.toUpperCase()+'_JPEG '+view+' '+jpeg.data.slice(i,i+3500));
      console.log('::endgroup::');
    }
  }
  stage='complete';checkHealth();
  await writeFile(join(output,'review-summary.json'),JSON.stringify({passed:true,review,browser,expectedViews:views,results},null,2));
}catch(error){
  console.error(error);console.error('VITE OUTPUT\n'+serverOutput);console.error('CHROME OUTPUT\n'+chromeOutput);process.exitCode=1;
  await writeFile(join(output,'review-summary.json'),JSON.stringify({passed:false,review,browser,stage,expectedViews:views,results,error:String(error.stack||error),serverOutput,chromeOutput},null,2)).catch(()=>{});
}
finally{ws?.close();chrome?.kill();server.kill();await delay(300);await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:250});}
