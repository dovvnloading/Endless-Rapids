// Real WebGL screenshots and journal smoke checks using runner-provided Chrome.
// No browser automation package or external runtime asset service is required.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findReviewBrowser, readReviewDebugPort } from './review-browser.mjs';

const photoOnly = process.argv.includes('--photo-only');
const nightOnly = process.argv.includes('--night-only');
const routesOnly = process.argv.includes('--routes-only');
const trialsOnly = process.argv.includes('--trials-only');
const output = nightOnly ? 'night-review-output' : photoOnly ? 'photo-review-output' : trialsOnly ? 'trials-review-output' : routesOnly ? 'route-review-output' : 'living-river-review-output';
const port = 4177;
const origin = `http://127.0.0.1:${port}`;
const deadline = Date.now() + (trialsOnly ? 10.5 : 9) * 60 * 1000;
const profile = await mkdtemp(join(tmpdir(), 'rapids-living-river-'));
const views = ['angler', 'camp', 'deer', 'otters', 'heron', 'ranger', 'cabin', 'cairn', 'tracks', 'bigfoot'];
const scenes = [
  ...views.map(view => ({ name: view, view, quality: 'high', camera: 'study', reaction: .3 })),
  { name: 'bigfoot-retreat', view: 'bigfoot', quality: 'high', camera: 'study', reaction: .9 },
  { name: 'bigfoot-kayak', view: 'bigfoot', quality: 'high', camera: 'kayak', reaction: .3 },
  { name: 'angler-kayak', view: 'angler', quality: 'high', camera: 'kayak', reaction: .3 },
  { name: 'angler-balanced', view: 'angler', quality: 'balanced', camera: 'study', reaction: .3 },
  { name: 'angler-low', view: 'angler', quality: 'low', camera: 'study', reaction: .3 },
];
const errors = [], results = [], pending = new Map();
let chrome, ws, nextId = 0, stage = 'startup', chromeOutput = '', serverOutput = '';
let serverExit = null, chromeExit = null, processError = null;
let viewport = { width: 1440, height: 900 };
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { serverOutput = (serverOutput + data).slice(-6000); });
server.on('error', error => { processError = error; });
server.on('exit', (code, signal) => { serverExit = { code, signal }; });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function checkHealth() {
  if (errors.length) throw Error(`${stage}: browser errors: ${JSON.stringify(errors)}`);
  if (processError) throw processError;
  if (serverExit) throw Error(`Vite stopped: ${JSON.stringify(serverExit)}`);
  if (chromeExit) throw Error(`Chrome stopped: ${JSON.stringify(chromeExit)}`);
  if (Date.now() >= deadline) throw Error(`Overall review deadline exceeded at ${stage}`);
}

async function until(predicate, timeout, label) {
  const end = Math.min(deadline, Date.now() + timeout);
  let lastError;
  while (Date.now() < end) {
    checkHealth();
    try {
      const result = await predicate();
      if (result) return result;
    } catch (error) {
      // Navigation may briefly invalidate a JavaScript execution context.
      // Page exceptions and shader failures are rejected by checkHealth.
      lastError = error;
    }
    await delay(200);
  }
  throw Error(`Timed out waiting for ${label}${lastError ? ': ' + lastError.message : ''}`);
}

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return reject(Error(`Browser unavailable: ${method}`));
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error(`CDP timeout at ${stage}: ${method}`));
    }, Math.max(1, Math.min(60000, deadline - Date.now())));
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression, options = {}) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...options });
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result?.value;
}

// Page.reload acknowledges before navigation commits. A ready flag alone may
// still describe the old page. Require a distinct document and a ready app.
async function reloadGame(label) {
  const previous = await evaluate('performance.timeOrigin');
  await send('Page.reload', { ignoreCache: false });
  await until(() => evaluate("performance.timeOrigin !== " + JSON.stringify(previous) +
    " && window.__ENDLESS_RAPIDS__?.getState().ready && window.__ENDLESS_RAPIDS__?.getState().screen === 'menu'"), 60000, label);
}

async function key(code, keyValue, virtualKeyCode, modifiers = 0) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: keyValue, windowsVirtualKeyCode: virtualKeyCode, modifiers });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyValue, windowsVirtualKeyCode: virtualKeyCode, modifiers });
}

async function click(selector) {
  await evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(selector)});
    if (!button || button.disabled || !button.getClientRects().length) throw Error('Unavailable control: ' + ${JSON.stringify(selector)});
    button.click();
  })()`, { userGesture: true });
}

async function settle() {
  await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))');
  checkHealth();
}

async function setViewport(width, height, mobile = false) {
  viewport = { width, height };
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 1 });
}

async function saveSummary(complete = false, failure = null) {
  await writeFile(join(output, 'summary.json'), JSON.stringify({ complete, stage, failure, errors, results }, null, 2));
}

async function capture(name, metadata = {}) {
  checkHealth();
  await settle();
  const screenshot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(join(output, `${name}.png`), Buffer.from(screenshot.data, 'base64'));
  const entry = { name, viewport: { ...viewport }, ...metadata };
  results.push(entry);
  await saveSummary();
  console.log('LIVING_RIVER_RENDER ' + JSON.stringify(entry));
  // Compact previews remain inspectable when only CI logs are available.
  const jpeg = await send('Page.captureScreenshot', { format: 'jpeg', quality: 58, fromSurface: true, clip: { x: 0, y: 0, ...viewport, scale: .6 } });
  console.log(`::group::Living River ${name} preview`);
  for (let offset = 0; offset < jpeg.data.length; offset += 3500) console.log(`LIVING_RIVER_JPEG ${name} ${jpeg.data.slice(offset, offset + 3500)}`);
  console.log('::endgroup::');
  checkHealth();
}

async function journalState(expectedScreen = 'paused') {
  const details = await evaluate(`(() => {
    const dialog = document.getElementById('journal-dialog');
    const bounds = dialog.getBoundingClientRect();
    const state = window.__ENDLESS_RAPIDS__.getState();
    const journal = window.__ENDLESS_RAPIDS__.getJournal();
    return {
      screen: state.screen, z: state.z, sightings: state.sightings || 0,
      open: dialog.open, focusedInside: dialog.contains(document.activeElement),
      cards: dialog.querySelectorAll('.journal-entry').length,
      discoveredCards: dialog.querySelectorAll('.journal-entry.discovered').length,
      progress: Number(dialog.querySelector('[role="progressbar"]').getAttribute('aria-valuenow')),
      outingCount: Number(dialog.querySelector('[data-value="journal-outing-count"]').textContent.replaceAll(',', '')),
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1 || dialog.scrollWidth > dialog.clientWidth + 1,
      insideViewport: bounds.left >= -1 && bounds.right <= innerWidth + 1 && bounds.top >= -1 && bounds.bottom <= innerHeight + 1,
      journal
    };
  })()`);
  assert.equal(details.screen, expectedScreen, 'Journal must preserve the expected game screen');
  assert.equal(details.open, true, 'Journal must be a visible native dialog');
  assert.equal(details.focusedInside, true, 'Keyboard focus must remain inside the journal');
  assert.equal(details.cards, views.length, 'Journal must contain every encounter kind');
  assert.ok(details.discoveredCards >= 1, 'The encountered angler must be discovered');
  assert.equal(details.discoveredCards, details.journal.discovered, 'Cards and persisted discoveries must agree');
  assert.equal(details.progress, details.journal.discovered, 'Accessible progress must match discoveries');
  if (expectedScreen === 'paused') assert.equal(details.outingCount, details.sightings, 'Outing count must match the game');
  assert.equal(details.horizontalOverflow, false, 'Journal must not overflow horizontally');
  assert.equal(details.insideViewport, true, 'Journal must fit inside the viewport');
  assert.ok(details.journal.entries.angler?.count >= 1, 'The opening angler must persist in the journal');
  return details;
}

try {
  await mkdir(output, { recursive: true });
  await until(async () => (await fetch(origin + '/tools/living-river-review.html', { signal: AbortSignal.timeout(5000) })).ok, 20000, 'Vite');
  const browser = await findReviewBrowser();
  console.log('REVIEW_BROWSER ' + browser);
  chrome = spawn(browser, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [chrome.stdout, chrome.stderr]) stream.on('data', data => { chromeOutput = (chromeOutput + data).slice(-8000); });
  chrome.on('error', error => { processError = error; });
  chrome.on('exit', (code, signal) => { chromeExit = { code, signal }; });
  const debugPort = await until(() => readReviewDebugPort(profile), 60000, 'Chrome');
  const tabs = await until(async () => {
    const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const tabs = await r.json(); return tabs.some(candidate => candidate.type === 'page') ? tabs : null;
  }, 15000, 'Chrome page target');
  const tab = tabs.find(candidate => candidate.type === 'page');
  assert.ok(tab, 'Chrome did not open a page');
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Chrome connection timed out')), 15000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', error => { clearTimeout(timer); reject(error); }, { once: true });
  });
  const recordError = message => {
    if (errors.length < 30 && !errors.some(error => error.stage === stage && error.message === message)) errors.push({ stage, message });
  };
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject, timer } = pending.get(message.id);
      clearTimeout(timer); pending.delete(message.id);
      if (message.error) reject(Error(JSON.stringify(message.error)));
      else resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') recordError(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') recordError(message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' '));
    if (message.method === 'Log.entryAdded' && /shader.*(?:error|fail)|error.*shader|webgl.*invalid/i.test(message.params.entry.text)) recordError(message.params.entry.text);
  });
  ws.addEventListener('close', () => {
    for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(Error('Chrome connection closed')); }
    pending.clear();
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await setViewport(1440, 900);

  if (nightOnly) {
    // Deterministic actual renderer, not a painted mock-up or a screenshot
    // of a dark pause overlay. Compare the same clear-water scene with
    // headlamp on/off and review the weather presets without a HUD.
    await setViewport(1152,720);
    const shots=[
      {name:'night-clear-lamp',view:'clear',quality:'high',headlamp:'on'},
      {name:'night-clear-natural',view:'clear',quality:'high',headlamp:'off'},
      {name:'night-fog-balanced',view:'fog',quality:'balanced',headlamp:'on'},
      {name:'night-storm-performance',view:'storm',quality:'low',headlamp:'on'}
    ];
    // A real navigation to a blank document between static fixtures releases
    // the previous page and its compositor surfaces before allocating another.
    async function releaseScene(){
      await send('Page.navigate',{url:'about:blank'});
      await until(()=>evaluate("location.href==='about:blank'"),10000,'release previous review context');
    }
    let beamMean=null;
    for(const shot of shots){
      await releaseScene();
      stage=shot.name;
      const query=new URLSearchParams({view:shot.view,quality:shot.quality,lighting:'night',headlamp:shot.headlamp,shot:shot.name,clean:'1'});
      await send('Page.navigate',{url:origin+'/tools/wildwater-review.html?'+query});
      const result=await until(async()=>{
        const s=await evaluate('window.__wildwaterReview');
        return s?.shot===shot.name&&s.ready?s:null;
      },60000,shot.name);
      assert.equal(result.lighting,'night');assert.equal(result.headlamp,shot.headlamp==='on');
      assert.equal(result.errors.length,0);assert.ok(result.drawCalls>0&&result.triangles>0);
      await capture(shot.name,result); // Record diagnostics even if the threshold fails.
      assert.ok(result.luminance.max-result.luminance.min>22&&result.luminance.mean>12&&result.luminance.riverMean>8,shot.name+' must have readable contrast: '+JSON.stringify(result.luminance));
      assert.ok(result.luminance.blackFraction<.12&&result.luminance.minTileMean>1,shot.name+' must contain a complete frame: '+JSON.stringify(result.luminance));
      if(shot.name==='night-clear-lamp')beamMean=result.luminance.riverMean;
      if(shot.name==='night-clear-natural')assert.ok(beamMean>result.luminance.riverMean,'Headlamp should brighten the same stretch of river');
      if(shot.quality==='low'){assert.equal(result.nightMotes,0);assert.equal(result.bankLights,0);}
      if(shot.view==='fog'||shot.view==='storm')assert.ok(result.lampFog>0,'Weather should activate local lamp scattering');
      if(shot.view==='clear')assert.equal(result.lampFog,0,'Clear air should not create a visible lamp shaft');
    }
    for(const view of ['camp','cabin']){
      await releaseScene();
      stage='night-'+view;
      const query=new URLSearchParams({view,quality:'high',lighting:'night',headlamp:'off',camera:'study',reaction:'.3',clean:'1'});
      await send('Page.navigate',{url:origin+'/tools/living-river-review.html?'+query});
      const result=await until(async()=>{
        const s=await evaluate('window.__livingRiverReview');
        return s?.view===view&&s.lighting==='night'&&s.ready?s:null;
      },60000,stage);
      await capture(stage,result);
      assert.ok(result.luminance.max-result.luminance.min>22&&result.luminance.mean>12,stage+' must have readable contrast: '+JSON.stringify(result.luminance));
      assert.ok(result.luminance.blackFraction<.12&&result.luminance.minTileMean>1,stage+' must contain a complete frame: '+JSON.stringify(result.luminance));
      assert.equal(result.bankLights,1,'A nearby occupied landmark owns one pooled warm light');
      assert.equal(result.headlamp,false);assert.ok(result.triangles>0);
    }
    stage='night-mobile-controls';
    await evaluate("localStorage.setItem('endless-rapids.settings.v1',JSON.stringify({version:1,value:{quality:'low',lighting:'night',headlamp:true,volume:0,muted:true,shake:false}}))");
    await setViewport(390,844,true);
    await send('Page.navigate',{url:origin+'/'});
    const state=()=>evaluate('window.__ENDLESS_RAPIDS__?.getState()'),stats=()=>evaluate('window.__ENDLESS_RAPIDS__?.getStats()');
    await until(async()=> (await state())?.ready&&(await stats())?.headlamp,60000,'stored night and lamp at boot');
    await capture('night-mobile-basecamp',{stats:await stats()});
    await click('.menu-screen [data-action="zen"]');
    await until(async()=> (await state()).screen==='playing',15000,'night free paddle');
    const hudLayout=await evaluate(`(()=>{const bounds=s=>document.querySelector(s).getBoundingClientRect(),a=bounds('.hud-score'),b=bounds('.hud-actions'),c=bounds('.hud-expedition');return {scoreClear:a.right<=b.left+1&&c.right<=a.left+1,controls:[...document.querySelectorAll('.hud-actions button:not([hidden])')].every(x=>{const r=x.getBoundingClientRect();return r.width>=40&&r.height>=40&&r.right<=innerWidth;})};})()`);
    assert.equal(hudLayout.scoreClear,true,'Night score must not overlap controls');assert.equal(hudLayout.controls,true,'Night action touch targets must fit');
    await click('[data-action="headlamp"]');
    await until(async()=> (await stats()).headlamp===false,15000,'touch HUD headlamp off');
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('endless-rapids.settings.v1')).value.headlamp"),false);
    await click('[data-action="photo"]');
    await until(async()=> (await stats()).photoLensEnabled,15000,'night photography');
    await click('[data-photo-action="headlamp"]');
    await until(async()=> (await stats()).headlamp,15000,'photo headlamp on');
    await capture('night-mobile-photo',{stats:await stats()});
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);
    await key('KeyN','n',78);
    await until(async()=> (await stats()).lighting==='day'&&(await stats()).headlamp===false,15000,'daylight removes local lights');
    assert.equal(await evaluate("document.querySelector('[data-photo-action=headlamp]').hidden"),true);
    await key('KeyN','n',78);
    await until(async()=> (await stats()).lighting==='night'&&(await stats()).headlamp,15000,'night restores saved lamp');
    await click('[data-photo-action="exit"]');
    await capture('night-mobile-descent',{stats:await stats()});
    checkHealth();stage='complete';await saveSummary(true);
    console.log('NIGHT_REVIEW_PASSED '+JSON.stringify({screenshots:results.length,beamMean}));
  } else if (photoOnly) {
    stage='photography-start';
    await send('Page.navigate',{url:origin+'/favicon.svg'});
    await until(()=>evaluate('location.origin === '+JSON.stringify(origin)),10000,'same-origin fixture');
    await evaluate("localStorage.setItem('endless-rapids.settings.v1', JSON.stringify({version:1,value:{quality:'balanced',volume:0,muted:true,shake:false}}))");
    await setViewport(960,640);
    await send('Page.navigate',{url:origin+'/'});
    const state=()=>evaluate('window.__ENDLESS_RAPIDS__?.getState()');
    const photo=()=>evaluate('window.__ENDLESS_RAPIDS__.getPhotoState()');
    const stats=()=>evaluate('window.__ENDLESS_RAPIDS__.getStats()');
    await until(async()=> (await state())?.ready,60000,'photo app startup');
    await click('.menu-screen [data-action="zen"]');
    await until(async()=> (await state()).screen==='playing',15000,'free paddle launch');
    await click('[data-action="photo"]');
    assert.equal((await photo()).active,true);
    assert.equal((await photo()).timeScale,.08);
    await until(async()=> (await stats()).photoLensEnabled,15000,'photographic post-processing');
    const start=await state();
    await until(async()=> (await state()).distance>start.distance+.25,45000,'slow but nonzero downstream motion');
    assert.ok((await state()).elapsed>start.elapsed);
    stage='photography-aim';
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:420,y:260,button:'left',buttons:1,clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:520,y:145,button:'left',buttons:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:520,y:145,button:'left',buttons:0,clickCount:1});
    await until(async()=>{const p=await photo();return p.yaw>.35&&p.pitch>.25;},15000,'aim toward the sun');
    await capture('photo-viewfinder',{photo:await photo(),stats:await stats()});
    stage='photography-export';
    async function exportShot(name){
      const result=await evaluate(`(async()=>{
        const save=document.querySelector('[data-photo-save]');
        const blob=await (await fetch(save.href)).blob();
        const bitmap=await createImageBitmap(blob);
        const sample=document.createElement('canvas');sample.width=16;sample.height=16;
        const ctx=sample.getContext('2d');ctx.drawImage(bitmap,0,0,16,16);
        const pixels=ctx.getImageData(0,0,16,16).data;
        let min=255,max=0;
        for(let i=0;i<pixels.length;i+=4){const l=(pixels[i]+pixels[i+1]+pixels[i+2])/3;min=Math.min(min,l);max=Math.max(max,l);}
        const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
        const info={width:bitmap.width,height:bitmap.height,type:blob.type,size:blob.size,min,max,filename:save.download,data};
        bitmap.close();return info;
      })()`);
      assert.equal(result.type,'image/png');
      assert.ok(result.width>200&&result.height>200&&result.size>1000);
      assert.ok(result.max-result.min>25&&result.max>40,'Export must contain a real rendered scene, not a blank canvas');
      assert.match(result.filename,/^endless-rapids-.*\.png$/);
      await writeFile(join(output,name+'.png'),Buffer.from(result.data.split(',')[1],'base64'));
      delete result.data;return result;
    }
    await click('[data-photo-action="capture"]');
    await until(()=>evaluate("document.querySelector('[data-photo-count]').textContent==='1 / 1'"),30000,'first captured PNG');
    const desktop=await exportShot('photo-export-desktop');
    await capture('photo-gallery',{photo:await photo(),export:desktop});
    stage='photography-mobile';
    await setViewport(390,844,true);await settle();
    await click('[data-photo-action="capture"]');
    await until(()=>evaluate("document.querySelector('[data-photo-count]').textContent==='2 / 2'"),30000,'second captured PNG');
    const mobile=await exportShot('photo-export-mobile');
    await click('[data-photo-action="previous"]');
    assert.equal(await evaluate("document.querySelector('[data-photo-count]').textContent"),'1 / 2');
    await click('[data-photo-action="next"]');
    assert.equal(await evaluate("document.querySelector('[data-photo-count]').textContent"),'2 / 2');
    assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
    await capture('photo-mobile',{photo:await photo(),export:mobile});
    stage='photography-night';
    await key('KeyN','n',78);
    await until(async()=> (await stats()).lighting==='night',15000,'moonlit photo rendering');
    assert.equal(await evaluate("document.querySelector('#lighting-setting').value"),'night');
    await settle();
    await capture('night-photo-viewfinder',{photo:await photo(),stats:await stats()});
    await click('[data-photo-action="capture"]');
    await until(()=>evaluate("document.querySelector('[data-photo-count]').textContent==='3 / 3'"),30000,'moonlit PNG');
    const moonlit=await exportShot('photo-export-night');
    assert.ok(moonlit.max-moonlit.min>25,'Night export preserves scene contrast');
    await key('KeyN','n',78);
    await until(async()=> (await stats()).lighting==='day',15000,'restore daylight');
    stage='photography-resume';
    await click('[data-photo-action="exit"]');
    assert.equal((await state()).screen,'playing');
    assert.equal((await photo()).timeScale,1);
    await until(async()=> !(await stats()).photoLensEnabled,15000,'restore ordinary rendering');
    const resumed=await state();
    await until(async()=> (await state()).distance>resumed.distance+1,15000,'normal-speed paddling');
    await key('KeyC','c',67);assert.equal((await photo()).active,true);
    await key('Escape','Escape',27);assert.equal((await photo()).active,false);
    await key('KeyC','c',67);assert.equal((await photo()).active,true);
    await key('KeyP','p',80);
    assert.equal((await state()).screen,'paused');assert.equal((await photo()).active,false);
    stage='photography-night-paused';
    const beforeNight=await state();
    await click('.paused-screen [data-action="settings"]');
    await evaluate("(()=>{const s=document.querySelector('#lighting-setting');s.value='night';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await until(async()=> (await stats()).lighting==='night',15000,'paused night switch');
    assert.equal((await state()).distance,beforeNight.distance);
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('endless-rapids.settings.v1')).value.lighting"),'night');
    await click('#settings-dialog [data-action="close"]');
    await settle();
    await capture('night-paused',{stats:await stats()});
    await key('KeyN','n',78);
    await until(async()=> (await stats()).lighting==='day',15000,'paused daylight restore');
    stage='photography-trial-lockout';
    await click('.paused-screen [data-action="menu"]');
    await click('.menu-screen [data-action="trials"]');
    await click('[data-launch-trial="race-the-current"]');
    await until(async()=> (await state()).screen==='playing'&&(await state()).trialId==='race-the-current',15000,'trial launch');
    assert.equal(await evaluate("document.querySelector('[data-action=photo]').hidden"),true);
    await key('KeyC','c',67);assert.equal((await photo()).active,false);
    checkHealth();
    stage='complete';await saveSummary(true);
    console.log('PHOTO_REVIEW_PASSED '+JSON.stringify({screenshots:results.length,desktop,mobile}));
  } else if (trialsOnly) {
    stage = 'trials-menu';
    await send('Page.navigate', { url: origin + '/favicon.svg' });
    await until(() => evaluate('location.origin === ' + JSON.stringify(origin)), 10000, 'same-origin fixture');
    await evaluate("localStorage.setItem('endless-rapids.settings.v1', JSON.stringify({version:1,value:{quality:'low',volume:0,muted:true,shake:false,ghost:true}}))");
    await setViewport(960, 760);
    await send('Page.navigate', { url: origin + '/' });
    const state = () => evaluate('window.__ENDLESS_RAPIDS__?.getState()');
    const records = () => evaluate('window.__ENDLESS_RAPIDS__.getTrialRecords()');
    // Keep real UI-driven runs, but distinguish slow progression from a stalled
    // trial, a screen transition, or a simulation bug in failed CI logs.
    async function waitForTrialFinish(id, timeout) {
      let lastState=null, lastReport=0;
      try {
        await until(async()=>{
          lastState=await state();
          if(lastState?.screen==='results')return true;
          if(Date.now()-lastReport>=15000){
            lastReport=Date.now();
            console.log('TRIAL_PROGRESS '+JSON.stringify({id,screen:lastState?.screen,trialId:lastState?.trialId,distance:lastState?.distance,elapsed:lastState?.elapsed,health:lastState?.health}));
          }
          return false;
        },timeout,'natural '+id+' completion');
      } catch(error) {
        throw Error(error.message+'; last trial state: '+JSON.stringify(lastState),{cause:error});
      }
      assert.equal(lastState.trialId,id);
    }
    const result = () => evaluate('window.__ENDLESS_RAPIDS__.getTrialResult()');
    const endless = () => evaluate("JSON.stringify([window.__ENDLESS_RAPIDS__.getRouteRecords(),window.__ENDLESS_RAPIDS__.getGhostSummaries(),localStorage.getItem('endless-rapids.records.v1')])");
    await until(async () => (await state())?.ready,60000,'trial app startup');
    const before = await endless();
    await click('.menu-screen [data-action="trials"]');
    assert.equal(await evaluate("document.getElementById('trials-dialog').open && document.getElementById('trials-dialog').contains(document.activeElement)"),true);
    assert.equal(await evaluate("document.querySelectorAll('[data-trial-card]').length"),6);
    assert.equal(await evaluate("document.querySelector('[data-trials=summary]').textContent"),'0 / 18 medal points');
    await capture('trials-desktop',{records:await records()});
    await setViewport(390,844,true);
    assert.equal(await evaluate("document.getElementById('trials-dialog').scrollWidth <= document.getElementById('trials-dialog').clientWidth + 1"),true);
    await capture('trials-mobile',{records:await records()});
    await setViewport(640,360);
    await click('[data-launch-trial="first-descent"]');
    await until(async()=>{const s=await state();return s?.screen==='playing'&&s.trialId==='first-descent'&&s.distance>2},15000,'launch first descent');
    assert.equal(await evaluate("!document.querySelector('[data-value=trial-hud]').hidden && document.querySelector('[data-value=gate-hint]').hidden"),true);
    assert.equal(await evaluate("document.activeElement===document.getElementById('world')"),true);
    await key('KeyP','p',80);
    await until(async()=> (await state()).screen==='paused',10000,'pause trial');
    const paused=await state();
    await delay(300);
    assert.equal((await state()).distance,paused.distance);
    assert.deepEqual(await records(),{});
    await click('.paused-screen [data-action="resume"]');
    stage='first-descent-finish';
    await until(async()=>{const s=await state();return s.screen==='playing'&&s.distance>=300&&s.distance<330&&await evaluate('window.__ENDLESS_RAPIDS__.getStats().trialFinishVisible')},180000,'approach real finish landmark');
    await capture('trial-finish-approach',{state:await state()});
    await waitForTrialFinish('first-descent',90000);
    const first=await result();
    assert.equal(first.status,'finished');
    assert.equal(first.id,'first-descent');
    assert.equal(first.medal,3);
    assert.ok((await state()).distance>=330 && (await state()).distance<330.4);
    assert.equal(await evaluate("document.querySelector('[data-value=trial-result-rank]').textContent"),'GOLD MEDAL');
    assert.deepEqual((await records())['first-descent'],{attempts:1,finishes:1,bestMetric:100,medal:3});
    assert.equal(await endless(),before);
    await setViewport(960,760);
    await capture('trial-gold-result',{result:first,records:await records()});
    stage='trial-abandon';
    await click('.results-screen [data-action="trials"]');
    assert.match(await evaluate("document.querySelector('[data-trial-record=first-descent] [data-trial-best]').textContent"),/Gold/);
    await setViewport(640,360);
    await click('[data-launch-trial="thread-the-needle"]');
    await until(async()=>{const s=await state();return s.screen==='playing'&&s.trialId==='thread-the-needle'&&s.distance>2},15000,'precision trial');
    await key('KeyP','p',80);
    await until(async()=> (await state()).screen==='paused',10000,'pause precision trial');
    await click('.paused-screen [data-action="restart"]');
    assert.equal((await state()).trialId,'thread-the-needle');
    await until(async()=> (await state()).distance>2,15000,'precision retry');
    await key('KeyP','p',80);
    await until(async()=> (await state()).screen==='paused',10000,'pause retried trial');
    await click('.paused-screen [data-action="menu"]');
    assert.equal((await records())['thread-the-needle'],undefined,'Abandoned trial must not count');
    stage='precision-trial-finish';
    await click('.menu-screen [data-action="trials"]');
    await click('[data-launch-trial="thread-the-needle"]');
    await until(async()=>{const s=await state();return s?.screen==='playing'&&s.trialId==='thread-the-needle'},15000,'precision trial launch');
    await waitForTrialFinish('thread-the-needle',210000);
    const precision=await result();
    assert.equal(precision.status,'finished');
    assert.equal(precision.id,'thread-the-needle');
    assert.equal(precision.medal,1,'Unsteered fixed course qualifies for bronze');
    assert.equal(precision.metric,2);
    assert.deepEqual((await records())['thread-the-needle'],{attempts:1,finishes:1,bestMetric:2,medal:1});
    assert.equal(await endless(),before);
    await setViewport(390,844,true);
    await capture('precision-trial-mobile-result',{result:precision,records:await records()});
    assert.equal(await evaluate("document.querySelector('.results-screen').scrollWidth <= document.querySelector('.results-screen').clientWidth + 1"),true);
    await setViewport(640,360);
    await click('.results-screen [data-action="menu"]');
    stage='time-trial-finish';
    await click('.menu-screen [data-action="trials"]');
    await click('[data-launch-trial="race-the-current"]');
    await until(async()=>{const s=await state();return s.screen==='playing'&&s.trialId==='race-the-current'},15000,'time trial launch');
    await waitForTrialFinish('race-the-current',260000);
    const timed=await result();
    assert.equal(timed.status,'finished');
    assert.equal(timed.medal,1,'Unboosted run qualifies for bronze');
    assert.match(await evaluate("document.querySelector('[data-value=trial-result-detail]').textContent"),/^\d+\.\d{2} s elapsed$/);
    const ghost=await evaluate('window.__ENDLESS_RAPIDS__.getTrialGhostSummary()');
    assert.ok(ghost && ghost.seed===491 && ghost.distance>=660 && !ghost.truncated);
    assert.equal(await endless(),before,'Trial records and ghosts must not change endless records');
    await setViewport(960,760);
    await capture('time-trial-result',{result:timed,ghost});
    const saved=await records();
    stage='trials-reload';
    await reloadGame('reload medals in a new document');
    assert.deepEqual(await records(),saved);
    assert.deepEqual(await evaluate('window.__ENDLESS_RAPIDS__.getTrialGhostSummary()'),ghost);
    await click('.menu-screen [data-action="trials"]');
    assert.match(await evaluate("document.querySelector('[data-trial-ghost]').textContent"),/Fastest-run ghost ready/);
    assert.equal(await evaluate("document.querySelector('[data-trials=summary]').textContent"),'5 / 18 medal points');
    await capture('trials-medals-persisted',{records:saved});
    await setViewport(640,360);
    await click('[data-launch-trial="race-the-current"]');
    await until(async()=> (await state()).screen==='playing',15000,'time trial ghost retry');
    await send('Input.dispatchKeyEvent',{type:'rawKeyDown',code:'KeyS',key:'s',windowsVirtualKeyCode:83});
    await until(()=>evaluate("(() => { const api=window.__ENDLESS_RAPIDS__; const g=api.getGhost(); return g?.pose && g.delta < -3.5 && api.getStats().ghostVisible; })()"),45000,'time trial ghost separation');
    await capture('trial-ghost-race',{ghost:await evaluate('window.__ENDLESS_RAPIDS__.getGhost()')});
    await send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyS',key:'s',windowsVirtualKeyCode:83});
    checkHealth();
    stage='complete';
    await saveSummary(true);
    console.log('TRIALS_REVIEW_PASSED '+JSON.stringify({screenshots:results.length,records:saved,ghost}));
  } else if (routesOnly) {
    stage = 'route-planner-mobile';
    await send('Page.navigate', { url: origin + '/favicon.svg' });
    await until(() => evaluate('location.origin === ' + JSON.stringify(origin)), 10000, 'same-origin fixture');
    await evaluate("localStorage.setItem('endless-rapids.settings.v1', JSON.stringify({version:1,value:{quality:'low',volume:0,muted:true,shake:false}})); localStorage.removeItem('endless-rapids.route-records.er1.v1')");
    await setViewport(390, 844, true);
    await send('Page.navigate', { url: origin + '/' });
    const state = () => evaluate('window.__ENDLESS_RAPIDS__?.getState()');
    const history = () => evaluate('window.__ENDLESS_RAPIDS__.getRouteRecords("classic")');
    await until(async () => (await state())?.ready, 60000, 'route app startup');
    await click('.menu-screen [data-action="routes"]');
    assert.equal(await evaluate("document.getElementById('routes-dialog').open && document.getElementById('routes-dialog').contains(document.activeElement)"), true);
    await click('[data-route="daily"]');
    assert.equal(await evaluate("document.querySelector('[data-route=day]').textContent"), new Date().toISOString().slice(0, 10));
    const enterCode = value => evaluate("(() => { const input = document.getElementById('route-code'); input.value = " + JSON.stringify(value) + "; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await enterCode('ER2-invalid');
    assert.equal(await evaluate("document.getElementById('route-code').getAttribute('aria-invalid')"), 'true');
    assert.equal(await evaluate("document.querySelector('[data-route=expedition]').disabled && document.querySelector('[data-route=zen]').disabled && document.querySelector('[data-route=copy]').disabled"), true);
    await enterCode('ER1-00000000');
    const sharedLink = await evaluate("document.getElementById('route-link').value");
    assert.equal(sharedLink, origin + '/?route=ER1-00000000');
    assert.equal(await evaluate("document.querySelectorAll('.route-gate-line').length"), 3);
    assert.equal(await evaluate("document.getElementById('routes-dialog').scrollWidth <= document.getElementById('routes-dialog').clientWidth + 1"), true);
    const verifyDock = async () => {
      const layout = await evaluate("(() => { const dialog = document.getElementById('routes-dialog'); const body = dialog.querySelector('.route-dialog-body'); const dock = dialog.querySelector('.route-launch'); const d = dialog.getBoundingClientRect(); const r = dock.getBoundingClientRect(); const button = dock.querySelector('[data-route=expedition]'); const b = button.getBoundingClientRect(); return { overflow: body.scrollWidth > body.clientWidth + 1, dockVisible: r.top >= d.top && r.bottom <= Math.min(innerHeight, d.bottom) + 1 && b.height >= 44 && b.bottom <= innerHeight, scrollTop: body.scrollTop }; })()");
      assert.equal(layout.overflow, false, 'Briefing must not overflow horizontally');
      assert.equal(layout.dockVisible, true, 'Launch controls must remain in the visible dialog');
      return layout;
    };
    assert.equal((await verifyDock()).scrollTop, 0);
    await capture('route-planner-mobile', { seed: 0 });
    await evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Denied in smoke test')) } })");
    await click('[data-route="copy"]');
    await until(() => evaluate("document.getElementById('route-copy-status').textContent.includes('Link selected')"), 5000, 'manual clipboard fallback');
    assert.equal(await evaluate("document.activeElement === document.getElementById('route-link') && document.activeElement.selectionStart === 0 && document.activeElement.selectionEnd === document.activeElement.value.length"), true);
    await click('[data-route="zen"]');
    await until(async () => { const s = await state(); return s.screen === 'playing' && s.seed === 0 && s.mode === 'zen' && s.distance > 1; }, 15000, 'zero-seed free paddle');
    assert.equal(await evaluate("document.activeElement === document.getElementById('world')"), true, 'Planner launch must transfer focus to the river after copying');
    await key('KeyP', 'p', 80);
    await until(async () => (await state()).screen === 'paused', 10000, 'P pauses after launching from clipboard fallback');
    await click('.paused-screen [data-action="routes"]');
    assert.equal(await evaluate("document.getElementById('route-code').readOnly && document.querySelector('.route-launch').hidden"), true);
    assert.equal(await evaluate("document.getElementById('route-link').value"), sharedLink);
    const shareZ = (await state()).z;
    await key('Escape', 'Escape', 27);
    await until(() => evaluate("!document.getElementById('routes-dialog').open"), 5000, 'close route share');
    assert.equal((await state()).screen, 'paused');
    assert.equal((await state()).z, shareZ);
    await click('.paused-screen [data-action="restart"]');
    assert.equal((await state()).seed, 0);
    await until(async () => (await state()).distance > 1, 15000, 'free paddle retry advances');
    await click('.playing-screen [data-action="pause"]');
    await until(async () => (await state()).screen === 'paused', 10000, 'pause retry');
    await click('.paused-screen [data-action="menu"]');
    assert.deepEqual(await history(), [], 'Free paddle must never add course records');
    assert.deepEqual(await evaluate('window.__ENDLESS_RAPIDS__.getGhostSummaries("classic")'), [], 'Free paddle must not record ghosts');
    stage = 'route-link-desktop';
    await setViewport(960, 600);
    await send('Page.navigate', { url: sharedLink });
    await until(() => evaluate("window.__ENDLESS_RAPIDS__?.getState().ready && document.getElementById('routes-dialog').open"), 60000, 'shared route import');
    assert.equal((await state()).screen, 'menu', 'Shared route must not auto-launch');
    assert.equal(await evaluate("document.getElementById('route-code').value"), 'ER1-00000000');
    await verifyDock();
    await capture('route-planner-desktop', { seed: 0 });
    await click('[data-route="expedition"]');
    await until(async () => { const s = await state(); return s.screen === 'playing' && s.seed === 0 && s.mode === 'expedition' && s.distance >= 30; }, 60000, 'shared expedition launch and recordable path');
    await key('KeyP', 'p', 80);
    await until(async () => (await state()).screen === 'paused', 10000, 'pause expedition');
    assert.deepEqual(await history(), [], 'Pausing must not finalize an outing');
    await click('.paused-screen [data-action="restart"]');
    assert.equal((await history())[0].attempts, 1, 'Retry finalizes exactly one expedition');
    const ghosts = await evaluate('window.__ENDLESS_RAPIDS__.getGhostSummaries("classic")');
    assert.equal(ghosts.length, 1);
    assert.equal(ghosts[0].seed, 0);
    assert.ok(ghosts[0].distance >= 30);
    assert.equal(ghosts[0].truncated, false);
    // Brake the new boat so the recorded ghost separates in the camera.
    await send('Input.dispatchKeyEvent', {type:'rawKeyDown',code:'KeyS',key:'s',windowsVirtualKeyCode:83});
    await until(() => evaluate("(() => { const api=window.__ENDLESS_RAPIDS__; const g=api.getGhost(); return g?.pose && g.delta < -3.5 && api.getStats().ghostVisible && !document.querySelector('[data-value=ghost-hud]').hidden; })()"), 45000, 'visible blue ghost and pace HUD');
    await capture('ghost-racing', await evaluate('window.__ENDLESS_RAPIDS__.getGhost()'));
    await send('Input.dispatchKeyEvent', {type:'keyUp',code:'KeyS',key:'s',windowsVirtualKeyCode:83});
    await until(async () => (await state()).distance > 1, 15000, 'second expedition advances');
    await key('KeyP', 'p', 80);
    await until(async () => (await state()).screen === 'paused', 10000, 'pause second expedition');
    const frozenGhost = await evaluate('window.__ENDLESS_RAPIDS__.getGhost()');
    await delay(250);
    assert.deepEqual(await evaluate('window.__ENDLESS_RAPIDS__.getGhost()'), frozenGhost, 'Paused ghost must not advance');
    await click('.paused-screen [data-action="settings"]');
    await click('#ghost-setting');
    assert.equal(await evaluate('window.__ENDLESS_RAPIDS__.getGhost()'), null);
    await until(() => evaluate('!window.__ENDLESS_RAPIDS__.getStats().ghostVisible'), 10000, 'hidden ghost renderer');
    await click('#ghost-setting');
    await key('Escape', 'Escape', 27);
    await until(() => evaluate("!document.getElementById('settings-dialog').open"), 5000, 'close ghost settings');
    await click('.paused-screen [data-action="menu"]');
    const saved = await history();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].seed, 0);
    assert.equal(saved[0].attempts, 2);
    stage = 'route-record-reload';
    const previousDocument = await evaluate('performance.timeOrigin');
    await send('Page.navigate', { url: origin + '/' });
    await until(() => evaluate('performance.timeOrigin !== ' + JSON.stringify(previousDocument) + " && window.__ENDLESS_RAPIDS__?.getState().ready && window.__ENDLESS_RAPIDS__?.getState().screen === 'menu'"), 60000, 'reload expedition history in a new document');
    assert.deepEqual(await history(), saved);
    assert.equal((await evaluate('window.__ENDLESS_RAPIDS__.getGhostSummaries("classic")'))[0].seed, 0);
    await click('.menu-screen [data-action="routes"]');
    await evaluate("(() => { const select = document.getElementById('route-recent'); select.value = 'ER1-00000000'; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
    assert.equal(await evaluate("document.getElementById('route-code').value"), 'ER1-00000000');
    assert.equal(await evaluate("document.querySelector('[data-route=attempts]').textContent"), '2 outings');
    assert.equal(await evaluate("document.querySelector('.route-record-stats').hidden"), false);
    assert.match(await evaluate("document.querySelector('[data-route=ghost-summary]').textContent"), /Ready to race/);
    await verifyDock();
    await capture('route-record-desktop', { record: saved[0] });
    await setViewport(390, 844, true);
    assert.equal(await evaluate("document.getElementById('routes-dialog').scrollWidth <= document.getElementById('routes-dialog').clientWidth + 1"), true);
    await verifyDock();
    await capture('route-record-mobile', { record: saved[0] });
    await evaluate("document.querySelector('.route-record-card').scrollIntoView({block:'center'})");
    await verifyDock();
    await capture('route-record-mobile-detail', { record: saved[0] });
    checkHealth();
    stage = 'complete';
    await saveSummary(true);
    console.log('ROUTE_REVIEW_PASSED ' + JSON.stringify({ screenshots: results.length, history: saved }));
  } else {
  for (const scene of scenes) {
    stage = scene.name;
    console.log('LIVING_RIVER_STEP ' + stage);
    const query = new URLSearchParams({ view: scene.view, quality: scene.quality, camera: scene.camera, reaction: String(scene.reaction) });
    await send('Page.navigate', { url: `${origin}/tools/living-river-review.html?${query}` });
    const result = await until(async () => {
      const value = await evaluate('window.__livingRiverReview || null');
      return value?.error || value?.ready && value.view === scene.view && value.quality === scene.quality && value.camera === scene.camera && value.reaction === scene.reaction ? value : null;
    }, 60000, `${stage} render`);
    checkHealth();
    assert.equal(result.ready, true, result.error || `${stage} did not finish`);
    assert.equal(result.site?.kind, scene.view, 'Review scene must contain the requested subject');
    assert.ok(Number.isFinite(result.triangles) && result.triangles > 0, 'Scene rendered no triangles');
    assert.ok(Number.isFinite(result.drawCalls) && result.drawCalls > 0, 'Scene made no rendering submissions');
    assert.equal(result.riverLife?.sites, 1, 'Exactly one Living River scene must be present');
    assert.equal(result.riverLife?.visibleSites, 1, 'The core subject must be visible in every preset');
    assert.equal(result.riverLife?.quality, scene.quality, 'River life must use the requested preset');
    assert.ok(Number.isFinite(result.riverLife?.triangles) && result.riverLife.triangles > 0, 'Living River scene has no geometry');
    assert.ok(Number.isFinite(result.riverLife?.meshes) && result.riverLife.meshes > 0, 'Living River scene has no meshes');
    if (scene.view === 'angler') assert.ok(result.riverLife.animatedActors >= 1, 'The angler must remain animated in every preset');
    if (scene.quality === 'low') assert.equal(result.riverLife.animatedActors, results.find(item => item.name === 'angler').riverLife.animatedActors, 'Performance must preserve the core actors');
    await capture(scene.name, result);
  }

  stage = 'app-first-sighting';
  console.log('LIVING_RIVER_STEP ' + stage);
  // Keep continuous gameplay affordable on the runner's software GPU; static
  // scene reviews and the desktop journal still use the full desktop viewport.
  await setViewport(960, 600);
  // This isolated browser profile is a test fixture. Use the real preference
  // format, then drive the app exclusively through controls and keyboard input.
  await evaluate(`(() => {
    localStorage.setItem('endless-rapids.settings.v1', JSON.stringify({ version: 1, value: { quality: 'low', volume: 0, muted: true, shake: false } }));
    localStorage.removeItem('endless-rapids.journal.v1');
    localStorage.removeItem('endless-rapids.records.v1');
  })()`);
  await send('Page.navigate', { url: origin + '/' });
  await until(() => evaluate("window.__ENDLESS_RAPIDS__?.getState().ready && !document.querySelector('[data-action=zen]').disabled"), 60000, 'game startup');
  assert.equal(await evaluate('window.__ENDLESS_RAPIDS__.getStats().quality'), 'low', 'UI smoke must use the saved Performance preference');
  await click('.menu-screen [data-action="zen"]');
  const firstState = await until(async () => {
    const state = await evaluate('window.__ENDLESS_RAPIDS__?.getState()');
    return state?.screen === 'playing' && state.mode === 'zen' && state.sightings >= 1 ? state : null;
  }, 75000, 'first natural sighting');
  await capture('first-sighting', { state: firstState });

  stage = 'desktop-journal';
  await key('KeyJ', 'j', 74);
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'paused' && document.getElementById('journal-dialog').open"), 5000, 'J opens and pauses');
  await setViewport(1440, 900);
  await settle();
  const desktopJournal = await journalState();
  for (let step = 0; step < 4; step++) {
    await key('Tab', 'Tab', 9);
    assert.equal(await evaluate("document.getElementById('journal-dialog').contains(document.activeElement)"), true, 'Tab must remain inside the modal journal');
  }
  await key('Tab', 'Tab', 9, 8);
  assert.equal(await evaluate("document.getElementById('journal-dialog').contains(document.activeElement)"), true, 'Shift+Tab must remain inside the modal journal');
  await evaluate("document.querySelector('#journal-dialog .dialog-close').focus({ preventScroll: true }); document.getElementById('journal-dialog').scrollTop = 0");
  await capture('journal-desktop', desktopJournal);

  stage = 'journal-pause-resume';
  await key('Escape', 'Escape', 27);
  await until(() => evaluate("!document.getElementById('journal-dialog').open"), 5000, 'Escape closes journal');
  const paused = await evaluate('window.__ENDLESS_RAPIDS__.getState()');
  assert.equal(paused.screen, 'paused', 'Closing notes must not resume the river');
  assert.equal(await evaluate("document.activeElement === document.querySelector('.paused-screen [data-action=resume]')"), true, 'Closing a journal opened from play must focus Resume');
  await delay(300);
  assert.equal((await evaluate('window.__ENDLESS_RAPIDS__.getState()')).z, paused.z, 'Paused river must not advance');
  await click('.paused-screen [data-action="resume"]');
  await until(async () => {
    const state = await evaluate('window.__ENDLESS_RAPIDS__.getState()');
    return state.screen === 'playing' && state.z > paused.z;
  }, 20000, 'resumed river movement');
  await key('KeyP', 'p', 80);
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'paused'"), 5000, 'pause after resuming');
  await key('KeyJ', 'j', 74);

  stage = 'mobile-journal';
  await setViewport(390, 844, true);
  await settle();
  const mobileJournal = await journalState();
  assert.deepEqual(mobileJournal.journal, desktopJournal.journal, 'Reopening notes cannot duplicate a sighting');
  await capture('journal-mobile', mobileJournal);

  stage = 'journal-reload';
  await key('Escape', 'Escape', 27);
  await reloadGame('reload journal in a new document');
  assert.deepEqual(await evaluate('window.__ENDLESS_RAPIDS__.getJournal()'), desktopJournal.journal, 'Field notes must survive reload');
  await click('.menu-screen [data-action="journal"]');
  await settle();
  await capture('journal-mobile-persisted', await journalState('menu'));
  // Exercise the actual frame loop with a synthetic standard-mapped gamepad.
  // This verifies integration, not hardware mapping or physical latency.
  stage = 'controller-play';
  await setViewport(960, 600, false);
  await key('Escape', 'Escape', 27);
  await evaluate(`(() => {
    window.__reviewPad = { index: 0, id: 'Synthetic standard controller', mapping: 'standard', connected: true,
      axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, () => ({pressed:false, value:0})) };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.__reviewPad] });
    window.__reviewPress = (index, pressed) => {
      window.__reviewPad.buttons[index] = {pressed, value: Number(pressed)};
    };
    document.querySelector('.menu-screen [data-action="start"]').focus();
  })()`);
  await settle();
  await evaluate('window.__reviewPress(13, true)');
  await until(() => evaluate("document.activeElement.dataset.action === 'zen'"), 10000, 'controller menu focus');
  await evaluate('window.__reviewPress(13, false)');
  await settle();
  await evaluate('window.__reviewPress(0, true)');
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'playing'"), 10000, 'controller launches free paddle');
  await settle();
  assert.equal(await evaluate('window.__ENDLESS_RAPIDS__.getState().boosting'), false, 'Held confirm must not surge after launch');
  await evaluate('window.__reviewPress(0, false)');
  await settle();
  await evaluate('window.__reviewPad.axes[0] = -.8; window.__reviewPress(7, true)');
  await until(() => evaluate("(() => { const s = window.__ENDLESS_RAPIDS__.getState(); return s.steer > .1 && s.boosting; })()"), 15000, 'analog steer and trigger surge');
  await evaluate('window.__reviewPad.axes[0] = 0; window.__reviewPress(7, false); window.__reviewPress(9, true)');
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'paused'"), 10000, 'controller pause');
  await settle();
  assert.equal(await evaluate("window.__ENDLESS_RAPIDS__.getState().screen"), 'paused', 'Held pause cannot resume');
  await evaluate('window.__reviewPress(9, false)');
  await settle();
  await evaluate('window.__reviewPress(9, true)');
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'playing'"), 10000, 'controller resume');
  await evaluate('window.__reviewPress(9, false)');
  await settle();
  await evaluate('window.__reviewPress(3, true)');
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'paused' && document.getElementById('journal-dialog').open"), 10000, 'controller journal pauses');
  await evaluate('window.__reviewPress(3, false)');
  await settle();
  await evaluate('window.__reviewPress(1, true)');
  await until(() => evaluate("!document.getElementById('journal-dialog').open"), 10000, 'controller back closes journal');
  assert.equal(await evaluate("window.__ENDLESS_RAPIDS__.getState().screen"), 'paused');
  await evaluate('window.__reviewPress(1, false)');
  await settle();
  await evaluate('window.__reviewPress(9, true)');
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'playing'"), 10000, 'resume after journal');
  await evaluate('window.__reviewPress(9, false)');
  await settle();
  await evaluate('window.__reviewPad.connected = false');
  await until(() => evaluate("window.__ENDLESS_RAPIDS__.getState().screen === 'paused' && !window.__ENDLESS_RAPIDS__.getControllerActive()"), 10000, 'disconnect pauses outing');
  const disconnected = await evaluate('window.__ENDLESS_RAPIDS__.getState().z');
  await settle();
  assert.equal(await evaluate('window.__ENDLESS_RAPIDS__.getState().z'), disconnected, 'Disconnected outing stays frozen');
  await capture('controller-disconnected', { distance: disconnected });
  checkHealth();
  stage = 'complete';
  await saveSummary(true);
  console.log('LIVING_RIVER_REVIEW_PASSED ' + JSON.stringify({ scenes: scenes.length, screenshots: results.length, journalDiscovered: desktopJournal.journal.discovered }));
  }
} catch (error) {
  console.error(error);
  console.error('VITE OUTPUT\n' + serverOutput);
  console.error('CHROME OUTPUT\n' + chromeOutput);
  process.exitCode = 1;
  try {
    const screenshot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await writeFile(join(output, 'failure.png'), Buffer.from(screenshot.data, 'base64'));
  } catch { /* A crashed renderer may be unable to capture its failure. */ }
  await saveSummary(false, String(error.stack || error)).catch(() => {});
} finally {
  ws?.close();
  chrome?.kill();
  server.kill();
  await delay(300);
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
}
