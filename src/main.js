import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import { Interface } from './ui/interface.js';
import { PhotoControls } from './ui/photo-mode.js';
import { PhotoMode } from './game/photo-mode.js';
import { Simulation, GAME } from './game/simulation.js';
import { GhostRecorder, ghostRace, ghostSummary } from './game/ghost.js';
import { getTrial, TIME_TRIAL, evaluateTrial } from './game/trials.js';
import { ControllerInput, pollGamepads, mergePaddlingInput } from './game/controller.js';
import { RiverAudio } from './game/audio.js';
import { RiverEncounters } from './game/encounters.js';
import { loadSettings, saveSettings, loadRecords, recordRun, loadJournal, recordSighting, loadRouteRecords, recordRouteRun, loadGhost, loadGhostSummaries, recordGhost, loadTrialRecords, recordTrialResult, loadTrialGhost, recordTrialGhost } from './game/persistence.js';
import { clamp, riverCenter } from './game/river.js';

const canvas = document.getElementById('world');
const audio = new RiverAudio();
const keys = new Set();
const controller = new ControllerInput();
const photo = new PhotoMode();
const menuSimulation = new Simulation({ seed: 21765, mode: 'zen' });
const menuEncounters = new RiverEncounters({ seed: 21765 });
let settings = loadSettings();
let records = loadRecords();
let simulation = null;
let encounters = null;
let renderer = null;
let screen = 'menu';
let ready = false;
let running = true;
let runSaved = false;
let runOutcome = null;
let ghostRecorder = null;
let ghostTrace = null;
let activeTrial = null;
let frameId = 0;
let previousTime = performance.now();
let hudClock = 0;
let averageFPS = 60;
let averageFrameTime = 1 / 60;
let statsPanel = null;
let statsClock = 0;

// Start phones with a lighter landscape and respect the operating system's
// motion preference. Explicitly saved choices always take precedence.
let hasSavedSettings = false;
try {
  hasSavedSettings = Boolean(localStorage.getItem('endless-rapids.settings.v1'));
} catch { /* Storage may be unavailable; session defaults still work. */ }
if (!hasSavedSettings) {
  if (matchMedia('(max-width: 700px)').matches) settings.quality = 'balanced';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) settings.shake = false;
}

const ui = new Interface({
  onStart: (mode, seed, ruleset) => startRun(mode, seed, null, ruleset),
  getRouteSeed: () => simulation?.state.seed,
  getRouteRuleset: () => simulation?.state.ruleset,
  getRouteRecords: ruleset => loadRouteRecords(undefined, ruleset),
  onTrial: id => startTrial(id),
  getTrialRecords: () => loadTrialRecords(),
  getTrialGhostSummary: () => ghostSummary(loadTrialGhost()),
  getGhostSummaries: ruleset => loadGhostSummaries(undefined, ruleset),
  onPause: () => pause(),
  onPhoto: () => togglePhoto(),
  onResume: () => resume(),
  onRestart: () => restart(),
  onMenu: () => returnToMenu(),
  onSettings: patch => applySettings(patch),
  onMute: () => toggleMute(),
  onHeadlamp: () => toggleHeadlamp(),
  onFullscreen: () => toggleFullscreen(),
});
const photoControls = new PhotoControls(ui.element, photo, { onExit: exitPhoto, onCapture: capturePhoto, onHeadlamp: toggleHeadlamp });
ui.setSettings(settings);
photoControls.setLighting(settings.lighting,settings.headlamp);
ui.setRecords(records);
ui.setJournal(loadJournal());
audio.setVolume(settings.volume);
audio.setMuted(settings.muted);
audio.setLighting(settings.lighting);

function freshSeed() {
  try { return crypto.getRandomValues(new Uint32Array(1))[0]; }
  catch { return (Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0; }
}

function clearInput() {
  keys.clear();
  ui.resetTouch();
  controller.reset();
}

function setScreen(next) {
  if (next !== 'playing') exitPhoto();
  clearInput();
  screen = next;
  ui.setScreen(next);
  document.body.dataset.mode = next;
  // Closing a planner can otherwise leave keyboard focus on its hidden text input.
  // Return control to the river synchronously for keyboard, touch and gamepad launches.
  if (next === 'playing') canvas.focus({ preventScroll: true });
}

async function activateAudio(cue) {
  const started = await audio.start();
  if (document.hidden) {
    if (audio.context?.state === 'running') await audio.context.suspend().catch(() => {});
    return false;
  }
  if (started && cue) audio.play(cue);
  return started;
}

function saveCurrentRun() {
  if (!simulation || runSaved) return;
  runSaved = true;
  if (activeTrial) {
    const trial = recordTrialResult(activeTrial.id, simulation.state);
    const result = trial?.result ?? evaluateTrial(activeTrial, simulation.state, true);
    const ghostSaved = result?.status === 'finished' && activeTrial.id === TIME_TRIAL.id && ghostRecorder ?
      recordTrialGhost(ghostRecorder.finish(simulation.state), simulation.state) : false;
    runOutcome = { trial, result, ghostSaved };
    return; // Trials never affect endless records or expedition ghosts.
  }
  if (simulation.state.distance <= 1) return;
  const previousRecords = loadRecords(undefined, simulation.state.ruleset);
  const route = recordRouteRun(simulation.state);
  const ghostSaved = ghostRecorder ? recordGhost(ghostRecorder.finish(simulation.state), undefined, simulation.state.ruleset) : false;
  records = recordRun(simulation.state);
  runOutcome = { previousRecords, route, ghostSaved };
  ui.setRecords(records);
}

function startTrial(id) {
  const trial = getTrial(id);
  if (!trial || !['menu', 'results'].includes(screen)) return;
  startRun('expedition', trial.seed, trial.id);
}

function startRun(mode = 'expedition', seed = freshSeed(), trialId = null, ruleset = 'whitewater') {
  if (!ready || (trialId !== null && !getTrial(trialId))) return;
  exitPhoto();
  saveCurrentRun();
  activeTrial = getTrial(trialId);
  if (activeTrial) { mode = 'expedition'; seed = activeTrial.seed; ruleset = activeTrial.ruleset; }
  simulation = new Simulation({ mode, seed, ruleset });
  const timeTrial = activeTrial?.id === TIME_TRIAL.id;
  ghostTrace = timeTrial ? loadTrialGhost() : !activeTrial && simulation.state.mode === 'expedition' ? loadGhost(simulation.state.seed, undefined, simulation.state.ruleset) : null;
  ghostRecorder = simulation.state.mode === 'expedition' && (!activeTrial || timeTrial) ? new GhostRecorder(simulation.state.seed, simulation.state) : null;
  ui.setTrial(activeTrial);
  encounters = new RiverEncounters({ seed });
  simulation.state.sightings = 0;
  ui.setRunSightings(0);
  runSaved = false;
  runOutcome = null;
  renderer.reset();
  previousTime = performance.now();
  hudClock = 0;
  setScreen('playing');
  ui.update(simulation.state);
  ui.updateGhost(settings.ghost ? ghostRace(ghostTrace, simulation.state) : null);
  void activateAudio('launch');
  ui.notify(activeTrial ? activeTrial.name : mode === 'zen' ? 'The river is yours.' : 'Find your line.', 'info');
}

function togglePhoto() {
  if (photo.active) return exitPhoto();
  if (!ready || !simulation || !photo.enter(screen, activeTrial)) {
    if (screen === 'playing' && activeTrial) ui.notify('Photography is available outside River Trials.');
    return;
  }
  clearInput();
  renderer.setPhotoMode(photo);
  photoControls.setActive(true);
  photoControls.updateState(simulation.state);
  canvas.focus({ preventScroll: true });
}

function exitPhoto() {
  if (!photo.active) return;
  photo.exit();
  renderer?.setPhotoMode(null);
  photoControls.setActive(false);
  clearInput();
  if (screen === 'playing') canvas.focus({ preventScroll: true });
}

async function capturePhoto() {
  if (!photo.active || !renderer || !simulation) throw Error('Photography is not active');
  const { seed, distance } = simulation.state;
  const name = 'endless-rapids-' + seed + '-' + Math.floor(distance) + 'm-' + Date.now() + '.png';
  return { blob: await renderer.capturePhoto(), name };
}

function pause() {
  if (screen !== 'playing') return;
  setScreen('paused');
  audio.update({ ...simulation.state, paused: true }, 0);
}

function resume() {
  if (!ready || screen !== 'paused' || !simulation || simulation.state.over) return;
  previousTime = performance.now();
  setScreen('playing');
  void activateAudio();
}

function restart() {
  if (!simulation) return startRun();
  const { mode, seed } = simulation.state;
  startRun(mode, seed, activeTrial?.id ?? null, simulation.state.ruleset);
}

function returnToMenu() {
  saveCurrentRun();
  records = loadRecords();
  ui.setRecords(records);
  activeTrial = null;
  ghostRecorder = ghostTrace = null;
  ui.setTrial(null);
  setScreen('menu');
  renderer?.reset();
  previousTime = performance.now();
  void activateAudio();
}

function finishRun() {
  if (!simulation || screen !== 'playing') return;
  exitPhoto();
  saveCurrentRun();
  screen = 'results';
  clearInput();
  ui.showResults(simulation.state, records, runOutcome);
  document.body.dataset.mode = screen;
}

function applySettings(patch) {
  const previousQuality = settings.quality;
  settings = saveSettings({ ...settings, ...patch });
  if (renderer && settings.quality !== previousQuality) renderer.setQuality(settings.quality);
  renderer?.setShake(settings.shake);
  renderer?.setLighting(settings.lighting);
  renderer?.setHeadlamp(settings.headlamp);
  if ('ghost' in patch) {
    renderer?.invalidate();
    ui.updateGhost(settings.ghost && simulation ? ghostRace(ghostTrace, simulation.state) : null);
  }
  audio.setVolume(settings.volume);
  audio.setMuted(settings.muted);
  audio.setLighting(settings.lighting);
  ui.setSettings(settings);
  photoControls.setLighting(settings.lighting,settings.headlamp);
  if ('volume' in patch || 'muted' in patch) void activateAudio();
}

function toggleLighting() {
  applySettings({ lighting: settings.lighting === 'night' ? 'day' : 'night' });
}

function toggleHeadlamp() {
  if (settings.lighting !== 'night') return;
  applySettings({ headlamp: !settings.headlamp });
}

function toggleMute() {
  applySettings({ muted: !settings.muted });
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else ui.notify('Fullscreen is unavailable in this browser.');
  } catch {
    ui.notify('Fullscreen is unavailable in this browser.');
  }
}

function handleEvents() {
  for (const event of simulation.consumeEvents()) {
    renderer.event(event);
    audio.play(event.type, event);
    ui.riverEvent(event);
    if (event.type === 'gate') ui.notify(`${event.perfect ? 'Perfect line' : 'Gate cleared'}  +${event.score}`, 'gate');
    else if (event.type === 'hit') ui.notify(event.source === 'bank' ? 'Watch the riverbank' : 'Keep your hull clear', 'hit');
    else if (event.type === 'near-miss') ui.notify(`Close call  +${event.score}`, 'near-miss');
    else if (event.type === 'pickup') ui.notify('Fresh energy  +75', 'pickup');
    else if (event.type === 'biome') ui.notify(event.name, 'biome');
    else if (event.type === 'gate-missed') ui.notify('New gate. New line.', 'info');
    else if (event.type === 'gameover') finishRun();
  }
}

function handleSightings() {
  const previousCount = simulation.state.sightings;
  simulation.state.sightings = encounters.count;
  for (const event of encounters.consumeEvents()) {
    ui.setJournal(recordSighting(event));
    ui.showSighting(event);
    audio.play('sighting', event);
  }
  if (previousCount !== encounters.count) ui.setRunSightings(encounters.count);
}

function isTextInput(target) {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

const playKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowDown', 'KeyA', 'KeyD', 'KeyS', 'Space', 'ShiftLeft', 'ShiftRight']);
const photoAimKeys = new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','KeyW','KeyS']);
window.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || ui.isDialogOpen) return;
  if (photo.active) {
    if (event.code === 'Escape' || event.code === 'KeyC' || event.code === 'KeyP') {
      event.preventDefault();
      if (!event.repeat) event.code === 'KeyP' ? pause() : exitPhoto();
      return;
    }
    if (isTextInput(event.target)) return; // Native slider keyboard controls.
    if (photoAimKeys.has(event.code)) { event.preventDefault(); keys.add(event.code); return; }
    if (event.repeat) return;
    if (event.code === 'Space' && !event.target.closest?.('button, a')) {
      event.preventDefault(); void photoControls.capture();
    } else if (event.code === 'KeyR') {
      event.preventDefault(); photo.resetAim(); photoControls.syncSettings();
    } else if (event.code === 'KeyJ') {
      event.preventDefault(); ui.openJournal();
    } else if (event.code === 'KeyL') {
      event.preventDefault(); toggleHeadlamp();
    } else if (event.code === 'KeyN') {
      event.preventDefault(); toggleLighting();
    } else if (event.code === 'KeyM') {
      event.preventDefault(); toggleMute();
    } else if (event.code === 'KeyF') {
      event.preventDefault(); void toggleFullscreen();
    }
    return;
  }
  if (isTextInput(event.target)) return;
  // Native dialog Escape and focus behavior stay intact.
  if (playKeys.has(event.code) && screen === 'playing') {
    event.preventDefault();
    keys.add(event.code);
  }
  if (event.repeat) return;
  if (event.code === 'Escape' || event.code === 'KeyP') {
    if (screen === 'playing') { event.preventDefault(); pause(); }
    else if (screen === 'paused') { event.preventDefault(); resume(); }
  } else if (event.code === 'KeyC' && screen === 'playing') {
    event.preventDefault();
    togglePhoto();
  } else if (event.code === 'KeyL') {
    event.preventDefault();
    toggleHeadlamp();
  } else if (event.code === 'KeyN') {
    event.preventDefault();
    toggleLighting();
  } else if (event.code === 'KeyM') {
    event.preventDefault();
    toggleMute();
  } else if (event.code === 'KeyF') {
    event.preventDefault();
    void toggleFullscreen();
  } else if (event.code === 'KeyJ') {
    event.preventDefault();
    ui.openJournal();
  } else if (event.code === 'Enter' && !event.target.closest?.('button, a')) {
    if (screen === 'menu') { event.preventDefault(); startRun(); }
    else if (screen === 'results') { event.preventDefault(); restart(); }
  } else if (event.code === 'F3') {
    event.preventDefault();
    toggleStats();
  }
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('pointermove', event => {
  if (event.pointerType !== 'touch') renderer?.setPointer(event.clientX / innerWidth * 2 - 1, event.clientY / innerHeight * 2 - 1);
});

function suspendForBackground() {
  clearInput();
  if (screen === 'playing') pause();
  if (audio.context?.state === 'running') void audio.context.suspend().catch(() => {});
}
window.addEventListener('blur', suspendForBackground);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendForBackground();
  previousTime = performance.now();
});
window.addEventListener('focus', () => {
  previousTime = performance.now();
  // A run remains paused until the player explicitly resumes it.
  if (screen === 'menu' && audio.context && !document.hidden) void activateAudio();
});
window.addEventListener('pagehide', () => {
  exitPhoto();
  saveCurrentRun();
  clearInput();
  if (audio.context?.state === 'running') void audio.context.suspend().catch(() => {});
});
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    previousTime = performance.now();
    // Leaving the page commits the outing. A back-forward-cache return shows
    // that completed outing rather than letting an already-counted run resume.
    if (simulation && runSaved && screen !== 'menu' && (activeTrial || simulation.state.distance > 1)) {
      screen = 'results';
      ui.showResults(simulation.state, records, runOutcome);
      document.body.dataset.mode = screen;
    } else {
      // Sub-metre endless outings were not recorded; they can still be resumed.
      if (simulation && runSaved && simulation.state.distance <= 1 && screen !== 'menu') runSaved = false;
      if (screen === 'playing') pause();
    }
  }
});

canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  running = false;
  ready = false;
  cancelAnimationFrame(frameId);
  saveCurrentRun();
  suspendForBackground();
  ui.showError('The graphics session was interrupted. Reload to return to the river. For a lighter experience, select Performance in landscape settings.');
});

function toggleStats() {
  if (!statsPanel) {
    statsPanel = document.createElement('output');
    statsPanel.setAttribute('aria-label', 'Rendering performance');
    statsPanel.style.cssText = 'position:fixed;left:16px;bottom:125px;z-index:12;padding:8px 12px;background:rgba(4,24,27,.82);color:#d3f56a;border:1px solid #46635b;font:12px/1.6 monospace;pointer-events:none;white-space:pre;';
    document.body.append(statsPanel);
  } else statsPanel.hidden = !statsPanel.hidden;
  statsClock = 1;
}

function handleController() {
  const input = controller.poll(pollGamepads(navigator));
  ui.setControllerActive(input.active);
  if (input.lost) {
    if (screen === 'playing') {
      pause();
      ui.notify('Controller disconnected. Resume when you are ready.');
    }
    return input;
  }
  const actions = input.actions;
  if (!actions.length) return input;
  if (ui.isDialogOpen) {
    if (actions.includes('back') || actions.includes('pause')) ui.closeDialog();
    else ui.navigateController(actions);
    return input;
  }
  if (screen === 'playing') {
    if (photo.active) {
      if (actions.includes('pause')) pause();
      else if (actions.includes('back') || actions.includes('photo')) exitPhoto();
      else if (actions.includes('journal')) ui.openJournal();
      else if (actions.includes('confirm')) void photoControls.capture();
      else if (actions.includes('up') || actions.includes('down')) {
        photo.set('fov', photo.fov + (actions.includes('up') ? -3 : 3)); photoControls.syncSettings();
      }
    } else if (actions.includes('pause') || actions.includes('back')) pause();
    else if (actions.includes('photo')) togglePhoto();
    else if (actions.includes('journal')) ui.openJournal();
  } else if (screen === 'paused' && (actions.includes('pause') || actions.includes('back'))) {
    resume();
  } else if (actions.includes('journal')) {
    ui.openJournal();
  } else {
    ui.navigateController(actions);
  }
  return input;
}

function stepFrame(now) {
  if (!running) return;
  frameId = requestAnimationFrame(stepFrame);
  const realDt = Math.max(0, (now - previousTime) / 1000);
  // Physics already integrates at 120 Hz with a bounded catch-up budget.
  // Do not silently slow trials to 75 ms per frame on slower graphics devices.
  // The existing focus/visibility resets still exclude background time.
  const dt = Math.min(realDt, GAME.maxFrame);
  previousTime = now;
  if (document.hidden) return;
  // Poll even while paused or in menus; never process input from an unfocused tab.
  const priorScreen = screen, priorPhoto = photo.active;
  const padInput = document.hasFocus() ? handleController() : { steer: 0, boost: false, brake: false };
  // The action which launches/resumes must never also surge or steer the boat.
  const sameMode = screen === priorScreen && photo.active === priorPhoto;
  const paddlingInput = sameMode ? padInput : { steer: 0, boost: false, brake: false };
  const runDt = sameMode ? photo.simulationDelta(dt) : 0;
  averageFrameTime += (Math.min(realDt, .5) - averageFrameTime) * .04;
  averageFPS = 1 / Math.max(averageFrameTime, 1 / 240);

  let visibleState;
  let objects;
  let visibleEncounters;
  if (screen === 'menu') {
    const desired = riverCenter(menuSimulation.state.z + 5);
    menuSimulation.step(dt * 0.24, { steer: clamp((desired - menuSimulation.state.x) * 0.14, -.2, .2) });
    menuSimulation.consumeEvents();
    visibleState = { ...menuSimulation.state, speed: 3.3, steer: 0, boosting: false };
    objects = menuSimulation.objects;
    menuEncounters.update(menuSimulation.state, dt * .24, { discover: false });
    visibleEncounters = menuEncounters.sites;
  } else {
    if (screen === 'playing') {
      // Looking along +Z reverses world X on screen. A and a leftward drag
      // therefore add world X, while D and rightward drag subtract world X.
      if (photo.active) {
        // View controls run in real time while the river advances slowly.
        const horizontal = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
        const vertical = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
        photo.aim(clamp(horizontal + (paddlingInput.lookX || 0), -1, 1) * dt * 1.4,
          clamp(vertical - (paddlingInput.lookY || 0), -1, 1) * dt * 1.25);
      }
      simulation.step(runDt, photo.active ? {} : mergePaddlingInput(keys, ui.touchInputs, paddlingInput), activeTrial?.distance ?? Infinity);
      ghostRecorder?.observe(simulation.state);
      encounters.update(simulation.state, runDt);
      handleSightings();
      handleEvents();
      if (screen === 'playing' && activeTrial && evaluateTrial(activeTrial, simulation.state)) finishRun();
      hudClock += dt;
      if (hudClock >= 1 / 16) {
        ui.update(simulation.state);
        ui.updateGhost(settings.ghost ? ghostRace(ghostTrace, simulation.state) : null);
        if (photo.active) photoControls.updateState(simulation.state);
        hudClock = 0;
      }
    }
    visibleState = simulation.state;
    objects = simulation.objects;
    visibleEncounters = encounters.sites;
  }

  const rival = settings.ghost && (screen === 'playing' || screen === 'paused') ? ghostRace(ghostTrace, visibleState) : null;
  renderer.update(screen === 'paused' || screen === 'results' ? 0 : photo.simulationDelta(dt), visibleState, objects, screen, realDt, visibleEncounters, rival?.pose ?? null, activeTrial?.distance ?? null);
  audio.update({ ...visibleState, mode: screen === 'menu' ? 'menu' : visibleState.mode, paused: screen === 'paused' || screen === 'results' }, dt);
  if (statsPanel && !statsPanel.hidden) {
    statsClock += dt;
    if (statsClock >= .5) {
      const stats = renderer.getStats();
      statsPanel.textContent = `${Math.round(averageFPS)} FPS · ${settings.quality}\n${stats.drawCalls} draws · ${Math.round(stats.triangles / 1000)}k triangles\n${stats.pixelRatio.toFixed(2)}× resolution · scene ${stats.updateMs.toFixed(1)} ms · render ${stats.renderMs.toFixed(1)} ms`;
      statsClock = 0;
    }
  }
}

async function boot() {
  try {
    ui.setLoading(.1, 'Finding the river…');
    await new Promise(resolve => requestAnimationFrame(resolve));
    const { GameRenderer } = await import('./render/renderer.js');
    ui.setLoading(.42, 'Carving the alpine wilderness…');
    await new Promise(resolve => requestAnimationFrame(resolve));
    renderer = new GameRenderer(canvas, settings);
    ui.setLoading(.78, 'Following the current…');
    menuEncounters.update(menuSimulation.state, 1 / 60, { discover: false });
    renderer.update(1 / 60, { ...menuSimulation.state, speed: 3.3 }, menuSimulation.objects, 'menu', 1 / 60, menuEncounters.sites);
    await new Promise(resolve => requestAnimationFrame(resolve));
    ready = true;
    previousTime = performance.now();
    ui.setLoading(1, 'The river is ready.');
    frameId = requestAnimationFrame(stepFrame);
  } catch (error) {
    console.error('Unable to start Endless Rapids:', error);
    running = false;
    ready = false;
    renderer?.dispose();
    ui.showError('This river needs a browser with WebGL 2 graphics. Try a recent Chrome, Edge, Firefox, or Safari browser with hardware acceleration enabled.');
  }
}

// Read-only diagnostics support reproducing a run and inspecting the release.
Object.defineProperty(window, '__ENDLESS_RAPIDS__', {
  configurable: true,
  value: Object.freeze({
    version: '2.0.0',
    getPhotoState: () => photo.snapshot(),
    getState: () => ({ screen, ready, photoMode: photo.active, trialId: activeTrial?.id ?? null, ...structuredClone(simulation ? simulation.state : menuSimulation.state) }),
    getStats: () => renderer ? { ...renderer.getStats(), fps: Math.round(averageFPS), quality: settings.quality } : null,
    getEncounters: () => (screen === 'menu' ? menuEncounters : encounters)?.sites.map(site => ({ ...site })) ?? [],
    getJournal: () => loadJournal(),
    getRouteRecords: ruleset => loadRouteRecords(undefined, ruleset),
    getTrialRecords: () => loadTrialRecords(),
    getTrialResult: () => screen === 'results' && activeTrial ? runOutcome?.result ?? null : null,
    getTrialGhostSummary: () => ghostSummary(loadTrialGhost()),
    getGhostSummaries: ruleset => loadGhostSummaries(undefined, ruleset),
    getGhost: () => !['playing', 'paused'].includes(screen) || !simulation || !settings.ghost ? null : ghostRace(ghostTrace, simulation.state),
    getControllerActive: () => Boolean(controller.owner),
  }),
});

void boot();
