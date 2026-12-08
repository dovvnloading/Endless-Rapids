import './style.css';
import { photoIcon } from './photo-mode.js';
import { ENCOUNTER_CATALOG } from '../game/encounters.js';
import { RoutePlanner, routeDialogMarkup } from './route-planner.js';
import { TrialSelector, trialDialogMarkup } from './trial-selector.js';
import { MEDALS, metricLabel, trialProgress } from '../game/trials.js';
import { RiverConditions, riverConditionsMarkup, riverResultsMarkup } from './river-conditions.js';

const icons = {
  headlamp: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 8h5l5-3v14l-5-3H3zM17 7l3-2M17 12h4M17 17l3 2" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  waves: '<svg viewBox="0 0 40 32" fill="none" aria-hidden="true"><path d="M3 7c5-5 9-5 14 0s9 5 14 0l6-4M3 16c5-5 9-5 14 0s9 5 14 0l6-4M3 25c5-5 9-5 14 0s9 5 14 0l6-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  volume: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m11 4-5 4H3v8h3l5 4V4ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  muted: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m11 4-5 4H3v8h3l5 4V4Zm5 5 6 6m0-6-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M4 17h16M8 4v6m8 4v6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="7" r="2.5" fill="currentColor"/><circle cx="16" cy="17" r="2.5" fill="currentColor"/></svg>',
  fullscreen: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 5v14m8-14v14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12m0-12L6 18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  leaf: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 3c-1 9-2 15-9 15a7 7 0 0 1-7-7c0-5 6-5 16-8ZM4 21 15 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  compass: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.3"/><path d="m15.7 8.3-2.1 5.3-5.3 2.1 2.1-5.3 5.3-2.1Z" fill="currentColor"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m14 2-9 12h6l-1 8 9-12h-6l1-8Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  mountain: '<svg viewBox="0 0 48 36" fill="none" aria-hidden="true"><path d="m2 31 14-22 7 11L32 3l14 28H2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="m27 12 5 4 4-5M12 15l4 3 3-3" stroke="currentColor" stroke-width="1.3"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 3h10v5c0 5-2 7-5 7S7 13 7 8V3Zm0 2H3v3c0 3 2 4 5 4m9-7h4v3c0 3-2 4-5 4M12 15v5m-4 1h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  journal: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v15M6 8l3 1m-3 3 3 1m6-4 3-1m-3 5 3-1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const formatDistance = (m = 0) => m >= 1000 ? `${(m / 1000).toFixed(2)}<span>km</span>` : `${Math.floor(m)}<span>m</span>`;
const formatScore = (value = 0) => Math.floor(value).toLocaleString('en-US');
const el = (root, selector) => root.querySelector(selector);
const dialogTabStops = dialog => [...dialog.querySelectorAll('a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]')]
  .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getAttribute('aria-disabled') !== 'true'
    && !node.closest('[hidden], [inert]') && node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible')
  // Positive tabindex values precede the normal DOM order, as in native Tab navigation.
  .sort((a, b) => (a.tabIndex > 0 ? a.tabIndex : Infinity) - (b.tabIndex > 0 ? b.tabIndex : Infinity));
const distanceLabel = (distance = 0) => distance >= 1000 ? `${(distance / 1000).toFixed(2)} km` : `${Math.floor(distance)} m`;
const encounterByKind = new Map(ENCOUNTER_CATALOG.map(entry => [entry.id, entry]));
const sightingPriority = rarity => rarity === 'legendary' ? 3 : rarity === 'rare' ? 2 : 1;

export class Interface {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.element = document.getElementById('app');
    this.screen = 'menu';
    this.touchInputs = { steer: 0, boost: false, brake: false };
    this.records = { bestDistance: 0, bestScore: 0, runs: 0 };
    this.settings = { quality: 'high', lighting: 'day', headlamp: true, volume: 0.6, muted: false, shake: true, ghost: true };
    this.lastState = {};
    this.noticeTimer = null;
    this.sightingTimer = null;
    this.activeSighting = null;
    this.pendingSighting = null;
    this.runSightings = 0;
    this.journal = { entries: {}, discovered: 0, totalSightings: 0 };
    this.dragPointer = null;
    this.previousFocus = null;
    this.ready = false;
    this.controllerActive = false;
    this.element.innerHTML = this.template();
    this.cache = {};
    this.element.querySelectorAll('[data-value]').forEach(node => this.cache[node.dataset.value] = node);
    this.routePlanner = new RoutePlanner(this);
    this.trialSelector = new TrialSelector(this);
    this.riverConditions = new RiverConditions(this.element, (text, type) => this.notify(text, type));
    this.trial = null;
    this.bind();
    this.setSettings(this.settings);
    this.setJournal(this.journal);
    this.setScreen('menu');
  }

  template() { return `
    <div class="scene-shade" aria-hidden="true"></div>
    <div class="screen menu-screen" data-screen="menu">
      <header class="menu-header">
        <a class="wordmark" href="#" aria-label="Endless Rapids basecamp">${icons.waves}<span>ENDLESS<br>RAPIDS</span></a>
        <span class="edition-mark" data-value="lighting-edition">A WHITEWATER EXPEDITION</span>
        <nav class="header-actions" aria-label="Game options">
          <button class="text-button guide-link" data-action="guide">Field guide <span>?</span></button>
          <button class="icon-button journal-button" data-action="journal" aria-label="Open field journal" title="Field journal (J)">${icons.journal}</button>
          <button class="icon-button" data-action="settings" aria-label="Open settings">${icons.settings}</button>
          <button class="icon-button fullscreen-button" data-action="fullscreen" aria-label="Toggle fullscreen">${icons.fullscreen}</button>
        </nav>
      </header>
      <div class="menu-content">
        <section class="menu-copy" aria-labelledby="game-title">
          <div class="eyebrow title-eyebrow"><span class="line-mark"></span> GO WHERE THE RIVER TAKES YOU</div>
          <h1 id="game-title"><span>ENDLESS</span><span>RAPIDS<span class="title-period">.</span></span></h1>
          <p class="menu-description">Find your line.<br>Lose yourself in the wild.</p>
          <div class="launch-actions">
            <button class="primary-button launch-button" data-action="start" disabled><span class="button-icon">${icons.waves}</span><span>BEGIN EXPEDITION</span><kbd data-value="launch-key">ENTER</kbd></button>
            <div class="menu-route-options"><button class="free-paddle-button" data-action="zen" disabled>${icons.leaf}<span>Free paddle</span></button><button class="text-button route-menu-button" data-action="routes" aria-label="Route planner" disabled>${icons.compass}<span>Routes</span></button><button class="text-button route-menu-button trial-menu-button" data-action="trials" aria-label="River Trials" disabled>${icons.trophy}<span>Trials</span></button></div>
          </div>
        </section>
        <aside class="route-card" aria-label="Current river">
          <div class="route-heading"><span>YOUR NEXT HORIZON</span>${icons.compass}</div>
          <div class="route-illustration" aria-hidden="true"><svg viewBox="0 0 300 90" fill="none"><path class="contour" d="M-10 56C29 7 49 15 79 43s47 23 75-9S212 0 243 31s31 13 65-5M-10 69C26 24 49 29 75 53s52 33 84-5 57-29 83 0 38 15 66-4M-10 82C28 43 46 44 75 67s57 29 90-6 48-23 77 0 42 13 65 1M-10 42C29-6 53 3 88 31s37 20 63-9 62-34 91-4 29 7 66-5"/><path class="river-route" d="M15 65c34-49 55 18 89-5s28-44 60-35 31 47 57 34 21-30 63-27"/><circle cx="15" cy="65" r="4" fill="currentColor"/><circle cx="284" cy="32" r="4" fill="#d3f56a"/><circle cx="284" cy="32" r="9" stroke="#d3f56a" stroke-opacity=".35"/></svg></div>
          <div class="route-name"><span>Alpine Reach</span><span class="route-index">01 / ∞</span></div>
          <div class="route-facts"><span>DYNAMIC WEATHER</span><span>CLASS II–V</span><span>ENDLESS</span></div>
          <div class="route-divider"></div>
          <div class="personal-best">${icons.trophy}<span>WILDWATER BEST</span><strong data-value="menu-best">—</strong></div>
        </aside>
      </div>
      <footer class="menu-footer">
        <button class="sound-toggle" data-action="mute" aria-label="Mute sound">${icons.volume}<span>THE SOUND OF THE WILD</span></button>
        <div class="menu-controls" data-value="menu-controls"><span><kbd>A</kbd><kbd>D</kbd> STEER</span><i></i><span><kbd>SPACE</kbd> SURGE</span><i></i><span><kbd>S</kbd> BRACE</span></div>
        <span class="footer-note">NO FINISH LINE. JUST FLOW.</span>
      </footer>
    </div>
    <div class="screen playing-screen" data-screen="playing" hidden>
      <div class="steering-pad" aria-hidden="true"></div>
      <header class="hud-top">
        <div class="hud-expedition"><span class="hud-label" data-value="biome">ALPINE REACH</span><div class="distance-value" data-value="distance">0<span>m</span></div><span class="mode-tag" data-value="mode">EXPEDITION</span><div class="ghost-hud" data-value="ghost-hud" hidden><span class="ghost-hud-label"><i aria-hidden="true"></i> GHOST</span><strong data-value="ghost-gap"></strong></div></div>
        <div class="hud-score"><span class="hud-label">RIVER SCORE</span><strong data-value="score">0</strong><span class="combo-display" data-value="combo">FIND YOUR FLOW</span></div>
        <div class="hud-right"><div class="hud-actions"><button class="icon-button hud-lamp" data-action="headlamp" aria-label="Toggle headlamp" title="Headlamp (L)" hidden>${icons.headlamp}</button><button class="icon-button hud-photo" data-action="photo" aria-label="Open photography mode" title="Photo mode (C)">${photoIcon}</button><button class="icon-button hud-journal journal-button" data-action="journal" aria-label="Open field journal and pause" title="Field journal (J)">${icons.journal}</button><button class="icon-button hud-pause" data-action="pause" aria-label="Pause game">${icons.pause}</button></div><div class="hull-display"><span class="hud-label">HULL</span><div class="hull-pips" aria-label="Hull health"><i></i><i></i><i></i><i></i><i></i></div></div></div>
      </header>
      ${riverConditionsMarkup()}
      <div class="run-notice" data-value="run-notice" aria-live="polite"></div>
      <aside class="sighting-card" data-value="sighting-card" aria-hidden="true"><span class="sighting-icon" aria-hidden="true">${icons.journal}</span><div><span class="sighting-kicker" data-value="sighting-kicker"></span><strong data-value="sighting-name"></strong><span class="sighting-location" data-value="sighting-location"></span><span class="sighting-saved">Saved in your field journal</span></div></aside>
      <div class="sighting-announcement" data-value="sighting-announcement" role="status" aria-live="polite" aria-atomic="true"></div>
      <div class="gate-hint" data-value="gate-hint">THREAD THE GREEN GATES</div><div class="trial-hud" data-value="trial-hud" hidden><div class="trial-hud-top"><span data-value="trial-name"></span><strong data-value="trial-distance"></strong></div><div class="trial-hud-track" role="progressbar" aria-label="Trial distance" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-value="trial-progress"></span></div><div class="trial-hud-bottom"><span data-value="trial-metric"></span><span data-value="trial-goal"></span></div></div>
      <footer class="hud-bottom">
        <div class="speedometer"><div class="speed-scale"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div><strong data-value="speed">0</strong><span>KM/H</span></div><span class="speed-caption" data-value="flow-label">RIVER FLOW</span></div>
        <div class="stamina-display"><div class="stamina-label"><span>${icons.bolt} SURGE</span><span class="surge-key">HOLD <kbd data-value="surge-key">SPACE</kbd></span></div><div class="stamina-track"><div data-value="stamina"></div></div><span class="stamina-caption" data-value="stamina-caption">LET GO TO RECOVER</span></div>
        <div class="hud-run-info"><span class="hud-label">GATES CLEARED</span><strong data-value="gates">00</strong><span class="hud-shortcut"><kbd data-value="pause-key">ESC</kbd> PAUSE</span></div>
      </footer>
      <div class="touch-controls"><button class="touch-button brake-button" data-touch="brake" aria-label="Hold to brace and slow">${icons.waves}<span>BRACE</span></button><span class="drag-hint">DRAG TO STEER</span><button class="touch-button surge-button" data-touch="boost" aria-label="Hold to surge">${icons.bolt}<span>SURGE</span></button></div>
    </div>
    <section class="screen overlay-screen paused-screen" data-screen="paused" hidden aria-labelledby="pause-title">
      <div class="pause-panel"><span class="eyebrow">TAKE A BREATH</span><h2 id="pause-title">The river<br>can wait.</h2><p>Your next line is right where you left it.</p><div class="panel-actions"><button class="primary-button" data-action="resume"><span data-value="resume-label">RESUME EXPEDITION</span> <kbd data-value="resume-key">ESC</kbd></button><button class="secondary-button" data-action="restart">Retry this course</button><button class="secondary-button" data-action="routes">Share this route</button><div class="panel-action-row"><button class="text-button" data-action="settings">Settings</button><button class="text-button" data-action="guide">Field guide</button><button class="text-button" data-action="journal">Field journal</button><button class="text-button" data-action="menu">Basecamp</button></div></div></div>
    </section>
    <section class="screen overlay-screen results-screen" data-screen="results" hidden aria-labelledby="results-title">
      <div class="results-panel"><span class="eyebrow" data-value="result-eyebrow">EVERY RIVER HAS A STORY</span><h2 id="results-title" data-value="result-title">What a<br>way to go.</h2><div class="result-distance" data-value="result-distance">0<span>m</span></div><span class="result-distance-label" data-value="result-distance-label">OF WILD WATER BEHIND YOU</span><div class="result-stats"><div><span>SCORE</span><strong data-value="result-score">0</strong></div><div><span>GATES</span><strong data-value="result-gates">0</strong></div><div><span>NEAR MISSES</span><strong data-value="result-misses">0</strong></div></div>${riverResultsMarkup()}<div class="result-record" data-value="result-global-record">${icons.trophy}<span data-value="result-record">Your story starts here.</span></div><div class="result-course-record" data-value="result-course-record" hidden><span class="route-label">COURSE BESTS</span><strong data-value="result-course-message"></strong><small data-value="result-course-stats"></small><small class="ghost-result" data-value="result-ghost-status" hidden>New personal ghost saved.</small></div><div class="trial-result-card" data-value="trial-result-card" hidden><div class="trial-result-medal" data-value="trial-result-medal"><span class="trial-medal-emblem" aria-hidden="true">✦</span><strong data-value="trial-result-rank"></strong></div><p data-value="trial-result-detail"></p><small data-value="trial-result-best"></small><small class="ghost-result" data-value="trial-result-ghost" hidden>Fastest-run ghost saved.</small></div><button class="result-journal" data-action="journal">${icons.journal}<span><strong data-value="result-sightings">0</strong> sightings this outing</span><span class="result-journal-link">View journal</span></button><div class="panel-actions"><button class="primary-button" data-action="restart"><span data-value="result-retry-label">PADDLE THIS COURSE AGAIN</span> <kbd data-value="retry-key">ENTER</kbd></button><div class="panel-action-row"><button class="text-button" data-action="routes">Share this route</button><button class="text-button" data-action="trials" hidden>All trials</button><button class="text-button" data-action="menu">Back to basecamp</button></div></div></div>
    </section>
    <div class="loading-screen" role="status" aria-live="polite"><div class="loading-mark">${icons.waves}</div><span class="eyebrow">ENDLESS RAPIDS</span><div class="loading-track"><div data-value="loading-progress"></div></div><span class="loading-caption" data-value="loading-label">Finding the river…</span></div>
    ${this.dialogs()}
    ${routeDialogMarkup(icons.close)}
    ${trialDialogMarkup(icons.close)}
    <div class="error-screen" hidden role="alert"><div class="error-panel">${icons.waves}<span class="eyebrow">A MOMENT ASHORE</span><h2>The river is<br>out of reach.</h2><p data-value="error-message"></p><button class="primary-button" data-action="reload">TRY AGAIN</button></div></div>
    <div class="toast" role="status" aria-live="polite"></div><div class="damage-flash" aria-hidden="true"></div>
  `; }

  dialogs() { return `
    <dialog class="game-dialog" id="guide-dialog" aria-labelledby="guide-title"><button class="icon-button dialog-close" data-action="close" aria-label="Close field guide">${icons.close}</button><span class="eyebrow">A FEW THINGS BEFORE YOU GO</span><h2 id="guide-title">Read the river.</h2><p class="dialog-intro">The current takes you forward. You choose the line.</p><div class="guide-grid"><div class="guide-item"><div class="guide-symbol">${icons.compass}</div><div><h3>Find your line</h3><p>Use <kbd>A</kbd> / <kbd>D</kbd> or <kbd>←</kbd> / <kbd>→</kbd> to steer. On touchscreens, drag across the river.</p></div></div><div class="guide-item"><div class="guide-symbol">${icons.bolt}</div><div><h3>Ride the rush</h3><p>Hold <kbd>SPACE</kbd> or <kbd>SHIFT</kbd> to surge. Release to recover. Hold <kbd>S</kbd> or <kbd>↓</kbd> to brace and slow.</p></div></div><div class="guide-item"><div class="guide-symbol gate-symbol"><i></i><i></i></div><div><h3>Keep it clean</h3><p>Pass between green gate poles to score and repair your hull. Cross close to the center for a perfect gate. Link gates without hits or misses for a higher multiplier.</p></div></div><div class="guide-item"><div class="guide-symbol">${icons.mountain}</div><div><h3>Respect the wild</h3><p>Rocks, rooted strainers and sweeping logs damage your hull. Give wood room to move. Stay outside whirlpool cores. Clean close passes earn near-miss points; Free paddle protects your hull.</p></div></div></div><div class="guide-discovery whitewater-guide"><span class="guide-symbol">${icons.waves}</span><div><h3>Make the difficult line look easy</h3><p>Class II–V rapids build from wave trains into technical chutes and boulder gardens. Read the downstream warning, move toward the clean line, and watch stability. Hold <kbd>S</kbd> / <kbd>↓</kbd> (or the touch BRACE button) to steady the kayak and resist the current. Start your brace just before a standing wave for a perfect brace; holding it also protects you. Clear a rapid without a hit and with steady control to earn a clean-descent bonus.</p></div></div><div class="guide-discovery whitewater-guide"><span class="guide-symbol">${icons.compass}</span><div><h3>The weather changes the descent</h3><p>Weather fronts travel with your seeded course. Rain, fog and thunderstorms change the view; crosswinds push the kayak sideways. Watch the forecast, leave more room in low visibility, and brace into rough water. The conditions panel shows the next rapid and three challenges for each expedition: perfect gates, clean descents and well-timed braces.</p></div></div><div class="guide-discovery"><span class="guide-symbol">${icons.journal}</span><div><h3>The banks have stories</h3><p>Watch for fishermen, wildlife and traces of life along the river. Sightings are added to your field journal as you pass in either mode. Keep your safe line; you never need to paddle ashore. Press <kbd>J</kbd> to pause and read your notes.</p></div></div><div class="guide-discovery"><span class="guide-symbol" aria-hidden="true">${icons.compass}</span><div><h3>Take the controller</h3><p>With a standard-mapped gamepad, steer with the left stick or D-pad. Hold RT / R2 (or the bottom face button) to surge; LT / L2 (or the left face button) to brace. Menu / Options pauses or resumes; the top face button opens the journal. In menus, use D-pad to move, bottom button to select and right button to go back. In settings, use left / right to adjust the focused option.</p></div></div><div class="guide-shortcuts"><span><kbd>ESC</kbd> / <kbd>P</kbd> Pause</span><span><kbd>J</kbd> Journal</span><span><kbd>M</kbd> Sound</span><span><kbd>N</kbd> Day / night</span><span><kbd>L</kbd> Headlamp</span><span><kbd>F</kbd> Fullscreen</span></div><button class="primary-button dialog-done" data-action="close">I'M READY FOR THE RIVER</button></dialog>
    <dialog class="game-dialog journal-dialog" id="journal-dialog" aria-labelledby="journal-title" aria-describedby="journal-intro"><button class="icon-button dialog-close" data-action="close" aria-label="Close field journal">${icons.close}</button><span class="eyebrow">THE LIVING RIVER</span><h2 id="journal-title">A river full of stories.</h2><p class="dialog-intro" id="journal-intro">People, wildlife, and things you almost missed. Every outing leaves a few more notes.</p><div class="journal-summary"><div><strong data-value="journal-progress-label">0 / ${ENCOUNTER_CATALOG.length}</strong><span>field notes discovered</span></div><div class="journal-outing"><strong data-value="journal-outing-count">0</strong><span>this outing</span></div></div><div class="journal-progress" role="progressbar" aria-label="Field notes discovered" aria-valuemin="0" aria-valuemax="${ENCOUNTER_CATALOG.length}" aria-valuenow="0"><span data-value="journal-progress"></span></div><p class="journal-guidance">Stay on your line and watch the banks. New observations are recorded automatically, in Expedition and Free paddle.</p><ul class="journal-grid" data-value="journal-entries" aria-label="River field notes"></ul><p class="journal-storage-note">Your notes stay on this device. Sightings are independent of your river score.</p><button class="primary-button dialog-done" data-action="close">CLOSE FIELD JOURNAL</button></dialog>
    <dialog class="game-dialog settings-dialog" id="settings-dialog" aria-labelledby="settings-title"><button class="icon-button dialog-close" data-action="close" aria-label="Close settings">${icons.close}</button><span class="eyebrow">MAKE YOURSELF AT HOME</span><h2 id="settings-title">Your kind of wild.</h2><div class="settings-list"><label class="setting-row" for="quality-setting"><span><strong>Landscape detail</strong><small>Fine detail, lighting and resolution</small></span><select id="quality-setting"><option value="high">Cinematic</option><option value="balanced">Balanced</option><option value="low">Performance</option></select></label><label class="setting-row" for="lighting-setting"><span><strong>Time of day</strong><small>Sunlit alpine river or moonlit night</small></span><select id="lighting-setting"><option value="day">Daylight</option><option value="night">Moonlit night</option></select></label><label class="setting-row" for="headlamp-setting"><span><strong>Paddler headlamp</strong><small>Illuminate the line ahead at night</small></span><span class="switch"><input id="headlamp-setting" type="checkbox" checked><span></span></span></label><label class="setting-row" for="volume-setting"><span><strong>Soundscape</strong><small>Water, wind and the rhythm of your paddle</small></span><span class="volume-control"><input id="volume-setting" type="range" min="0" max="100" step="1" value="60" aria-label="Soundscape volume"><output for="volume-setting" id="volume-output">60%</output></span></label><label class="setting-row" for="mute-setting"><span><strong>Mute audio</strong><small>A quiet moment on the river</small></span><span class="switch"><input id="mute-setting" type="checkbox"><span></span></span></label><label class="setting-row" for="shake-setting"><span><strong>Camera motion</strong><small>Gentle waves and impact feedback</small></span><span class="switch"><input id="shake-setting" type="checkbox" checked><span></span></span></label><label class="setting-row" for="ghost-setting"><span><strong>Personal ghost</strong><small>Race your recorded line and pace on a familiar course</small></span><span class="switch"><input id="ghost-setting" type="checkbox" checked><span></span></span></label></div><p class="settings-note">Settings, personal records and field notes are saved on this device.</p><button class="primary-button dialog-done" data-action="close">BACK TO THE RIVER</button></dialog>
  `; }

  bind() {
    this.element.addEventListener('click', event => {
      const button = event.target.closest('[data-action]');
      if (!button || button.disabled) return;
      const action = button.dataset.action;
      if (action === 'start' || action === 'zen') this.callbacks.onStart?.(action === 'zen' ? 'zen' : 'expedition');
      if (action === 'resume') this.callbacks.onResume?.();
      if (action === 'restart') this.callbacks.onRestart?.();
      if (action === 'menu') this.callbacks.onMenu?.();
      if (action === 'pause') this.callbacks.onPause?.();
      if (action === 'photo') this.callbacks.onPhoto?.();
      if (action === 'fullscreen') this.callbacks.onFullscreen?.();
      if (action === 'mute') this.callbacks.onMute?.();
      if (action === 'headlamp') this.callbacks.onHeadlamp?.();
      if (action === 'guide' || action === 'settings') this.openDialog(action);
      if (action === 'journal') this.openJournal();
      if (action === 'routes') this.routePlanner.open();
      if (action === 'trials') this.trialSelector.open();
      if (action === 'close') this.closeDialog();
      if (action === 'reload') location.reload();
    });
    el(this.element, '.wordmark').addEventListener('click', event => event.preventDefault());
    this.element.querySelectorAll('dialog').forEach(dialog => {
      dialog.addEventListener('cancel', event => { event.preventDefault(); this.closeDialog(); });
      dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) this.closeDialog();
      });
    });
    // Some browsers allow Tab to leave a native modal for browser chrome.
    // Wrap at its visible, enabled boundaries while leaving ordinary form
    // navigation and Escape to their existing native handlers.
    document.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const dialog = el(this.element, 'dialog[open]');
      if (!dialog) return;
      const stops = dialogTabStops(dialog);
      const index = stops.indexOf(document.activeElement);
      if (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === stops.length - 1) {
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        if (!stops.length) dialog.focus();
      }
    }, true);
    document.addEventListener('focusin', event => {
      const dialog = el(this.element, 'dialog[open]');
      if (dialog && !dialog.contains(event.target)) {
        (dialogTabStops(dialog)[0] || dialog).focus({ preventScroll: true });
      }
    });
    const patch = value => { this.setSettings({ ...this.settings, ...value }); this.callbacks.onSettings?.(value); };
    el(this.element, '#quality-setting').addEventListener('change', e => patch({ quality: e.target.value }));
    el(this.element, '#lighting-setting').addEventListener('change', e => patch({ lighting: e.target.value }));
    el(this.element, '#headlamp-setting').addEventListener('change', e => patch({ headlamp: e.target.checked }));
    el(this.element, '#volume-setting').addEventListener('input', e => patch({ volume: Number(e.target.value) / 100 }));
    el(this.element, '#mute-setting').addEventListener('change', e => patch({ muted: e.target.checked }));
    el(this.element, '#shake-setting').addEventListener('change', e => patch({ shake: e.target.checked }));
    el(this.element, '#ghost-setting').addEventListener('change', e => patch({ ghost: e.target.checked }));
    const pad = el(this.element, '.steering-pad');
    pad.addEventListener('pointerdown', event => {
      if (this.screen !== 'playing' || event.pointerType === 'mouse' && event.button !== 0) return;
      this.dragPointer = event.pointerId;
      this.dragStart = event.clientX;
      pad.setPointerCapture(event.pointerId);
      pad.classList.add('dragging');
      event.preventDefault();
    });
    pad.addEventListener('pointermove', event => {
      if (event.pointerId !== this.dragPointer) return;
      this.touchInputs.steer = Math.max(-1, Math.min(1, (event.clientX - this.dragStart) / Math.min(100, innerWidth * .18)));
    });
    const releaseDrag = event => {
      if (event.pointerId !== this.dragPointer) return;
      this.dragPointer = null;
      this.touchInputs.steer = 0;
      pad.classList.remove('dragging');
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => pad.addEventListener(name, releaseDrag));
    this.element.querySelectorAll('[data-touch]').forEach(button => {
      const key = button.dataset.touch;
      button.addEventListener('pointerdown', event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.touchInputs[key] = true;
        button.classList.add('held');
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => button.addEventListener(name, () => {
        this.touchInputs[key] = false;
        button.classList.remove('held');
      }));
    });
    window.addEventListener('blur', () => this.resetTouch());
  }

  resetTouch() {
    this.touchInputs.steer = 0;
    this.touchInputs.boost = false;
    this.touchInputs.brake = false;
    this.dragPointer = null;
    this.element.querySelectorAll('.held, .dragging').forEach(node => node.classList.remove('held', 'dragging'));
  }

  setControllerActive(active) {
    if (this.controllerActive === active) return;
    this.controllerActive = active;
    this.element.classList.toggle('controller-active', active);
    this.cache['menu-controls'].innerHTML = active
      ? '<span><kbd>STICK</kbd> STEER</span><i></i><span><kbd>RT / R2</kbd> SURGE</span><i></i><span><kbd>LT / L2</kbd> BRACE</span>'
      : '<span><kbd>A</kbd><kbd>D</kbd> STEER</span><i></i><span><kbd>SPACE</kbd> SURGE</span><i></i><span><kbd>S</kbd> BRACE</span>';
    this.cache['surge-key'].textContent = active ? 'RT / R2' : 'SPACE';
    this.cache['pause-key'].textContent = active ? 'MENU' : 'ESC';
    this.cache['launch-key'].textContent = active ? 'A / ×' : 'ENTER';
    this.cache['resume-key'].textContent = active ? 'MENU' : 'ESC';
    this.cache['retry-key'].textContent = active ? 'A / ×' : 'ENTER';
  }

  navigateController(actions) {
    const dialog = el(this.element, 'dialog[open]');
    const root = dialog || el(this.element, `[data-screen="${this.screen}"]`);
    if (!root) return;
    const stops = dialogTabStops(root).filter(node => !node.matches('.wordmark'));
    if (!stops.length) return;
    const primary = dialog ? stops[0] : root.querySelector('.primary-button');
    let current = stops.includes(document.activeElement) ? document.activeElement : (stops.includes(primary) ? primary : stops[0]);
    const horizontal = actions.includes('left') ? -1 : actions.includes('right') ? 1 : 0;
    const vertical = actions.includes('up') ? -1 : actions.includes('down') ? 1 : 0;
    if (horizontal && !vertical && current.matches('select, input[type="range"]')) {
      if (current.tagName === 'SELECT') {
        const options = [...current.options];
        for (let index = current.selectedIndex + horizontal; index >= 0 && index < options.length; index += horizontal) {
          if (options[index].disabled) continue;
          current.selectedIndex = index;
          current.dispatchEvent(new Event('change', { bubbles: true }));
          break;
        }
      } else {
        const before = current.value;
        current[horizontal > 0 ? 'stepUp' : 'stepDown'](5);
        if (current.value !== before) current.dispatchEvent(new Event('input', { bubbles: true }));
      }
      current.focus();
    } else if (vertical || horizontal) {
      const direction = vertical || horizontal;
      current = stops[(stops.indexOf(current) + direction + stops.length) % stops.length];
      current.focus();
    } else if (actions.includes('confirm')) {
      current.focus();
      if (current.matches('button, a, input[type="checkbox"]')) current.click();
      // Selects and sliders are adjusted directly with the D-pad.
    }
  }

  get isDialogOpen() { return Boolean(el(this.element, 'dialog[open]')); }

  openJournal() {
    const fromPlay = this.screen === 'playing';
    if (fromPlay) this.callbacks.onPause?.();
    this.openDialog('journal');
    // The HUD opener is hidden while paused. Return focus to a visible control.
    if (fromPlay) this.previousFocus = el(this.element, '.paused-screen [data-action="resume"]');
  }

  openDialog(name) {
    if (this.isDialogOpen) this.closeDialog();
    this.previousFocus = document.activeElement;
    const dialog = el(this.element, `#${name}-dialog`);
    dialog?.showModal();
  }

  closeDialog() {
    const wasOpen = this.isDialogOpen;
    this.element.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    if (wasOpen) this.previousFocus?.focus?.({ preventScroll: true });
  }

  setScreen(screen) {
    if (this.screen !== screen) this.resetTouch();
    this.screen = screen;
    this.element.dataset.screen = screen;
    this.element.querySelectorAll('[data-screen]').forEach(node => node.hidden = node.dataset.screen !== screen);
    this.closeDialog();
    if (screen !== 'playing') {
      this.element.classList.remove('is-boosting', 'hull-critical', 'is-bracing', 'in-rapid');
      this.clearSighting();
    }
    const focusSelector = screen === 'menu' ? '[data-action="start"]' : screen === 'paused' ? '[data-action="resume"]' : screen === 'results' ? '.results-panel [data-action="restart"]' : null;
    if (focusSelector && this.ready) requestAnimationFrame(() => {
      if (this.screen === screen && !this.isDialogOpen) el(this.element, focusSelector)?.focus({ preventScroll: true });
    });
  }

  setTrial(trial) {
    this.trial = trial;
    this.element.querySelector('[data-action="photo"]').hidden = Boolean(trial);
    this.cache['trial-hud'].hidden = !trial;
    this.cache['gate-hint'].hidden = Boolean(trial);
    this.cache['resume-label'].textContent = trial ? 'RESUME TRIAL' : 'RESUME EXPEDITION';
    this.element.querySelector('.paused-screen [data-action="routes"]').hidden = Boolean(trial);
    this.element.querySelector('.results-screen [data-action="routes"]').hidden = Boolean(trial);
    this.element.querySelector('.results-screen [data-action="trials"]').hidden = !trial;
    this.cache['result-retry-label'].textContent = trial ? 'RETRY TRIAL' : 'PADDLE THIS COURSE AGAIN';
    this.element.classList.toggle('is-trial', Boolean(trial));
  }

  updateTrial(state) {
    if (!this.trial) return;
    const progress = trialProgress(this.trial, state);
    this.cache['trial-name'].textContent = this.trial.name.toUpperCase();
    this.cache['trial-distance'].textContent = progress.distance + ' / ' + progress.target + ' m';
    this.cache['trial-progress'].style.width = (progress.fraction * 100) + '%';
    this.cache['trial-progress'].parentElement.setAttribute('aria-valuenow', String(Math.round(progress.fraction * 100)));
    this.cache['trial-metric'].textContent = progress.metric;
    this.cache['trial-goal'].textContent = progress.goal;
  }

  updateGhost(race) {
    const panel = this.cache['ghost-hud'];
    panel.hidden = !race;
    if (!race) return;
    const text = race.ended ? (race.truncated ? 'TRACE ENDED' : 'GHOST FINISHED') :
      Math.abs(race.delta) < 1 ? 'LEVEL' : Math.round(Math.abs(race.delta)) + ' m ' + (race.delta > 0 ? 'AHEAD' : 'BEHIND');
    if (this.cache['ghost-gap'].textContent !== text) this.cache['ghost-gap'].textContent = text;
    panel.dataset.pace = race.ended ? 'ended' : race.delta > 1 ? 'ahead' : race.delta < -1 ? 'behind' : 'level';
  }

  update(state) {
    this.lastState = state;
    if (this.screen !== 'playing') return;
    this.cache.distance.innerHTML = formatDistance(state.distance);
    this.cache.score.textContent = formatScore(state.score);
    const combo = state.multiplier || 1;
    this.cache.combo.textContent = combo > 1 ? `${combo.toFixed(1).replace('.0', '')}× FLOW MULTIPLIER` : 'FIND YOUR FLOW';
    this.cache.combo.classList.toggle('active', combo > 1);
    this.cache.speed.textContent = Math.round((state.speed || 0) * 3.6);
    this.cache.gates.textContent = String(state.gates || 0).padStart(2, '0');
    this.cache.stamina.style.transform = `scaleX(${Math.max(0, Math.min(1, (state.stamina ?? 100) / 100))})`;
    this.cache['stamina-caption'].textContent = state.boosting ? 'STAY IN THE FLOW' : (state.stamina ?? 100) < 30 ? 'CATCH YOUR BREATH' : 'LET GO TO RECOVER';
    this.cache['flow-label'].textContent = state.boosting ? 'RIDING THE RUSH' : 'RIVER FLOW';
    const biomes = ['ALPINE REACH', 'GRANITE GORGE', 'AMBER WILDS'];
    this.cache.biome.textContent = biomes[(state.biomeIndex || 0) % 3];
    this.cache.mode.textContent = this.trial ? 'RIVER TRIAL' : state.mode === 'zen' ? 'FREE PADDLE' : 'EXPEDITION';
    this.updateTrial(state);
    this.riverConditions.update(state, { trial: this.trial, controller: this.controllerActive });
    const health = state.health ?? 100;
    this.element.querySelectorAll('.hull-pips i').forEach((pip, index) => pip.classList.toggle('empty', health <= index * 20));
    el(this.element, '.hull-pips').setAttribute('aria-label', `Hull health ${Math.ceil(health)} percent`);
    this.element.querySelectorAll('.speed-scale i').forEach((pip, index) => pip.classList.toggle('active', index < (state.speed || 0) / 30 * 12));
    this.element.classList.toggle('is-boosting', Boolean(state.boosting));
    this.element.classList.toggle('hull-critical', health < 25 && state.mode !== 'zen');
    this.cache['gate-hint'].classList.toggle('faded', (state.elapsed || 0) > 12);
  }

  riverEvent(event) {
    if (this.screen === 'playing') this.riverConditions.event(event);
  }

  setRecords(records = {}) {
    this.records = { ...this.records, ...records };
    this.cache['menu-best'].innerHTML = this.records.bestDistance > 0 ? formatDistance(this.records.bestDistance) : 'THE RIVER AWAITS';
  }

  setRunSightings(count = 0) {
    this.runSightings = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    this.cache['journal-outing-count'].textContent = formatScore(this.runSightings);
    this.cache['result-sightings'].textContent = formatScore(this.runSightings);
    if (this.runSightings === 0) this.clearSighting();
  }

  setJournal(journal = {}) {
    this.journal = journal;
    const entries = journal.entries || {};
    const list = this.cache['journal-entries'];
    const fragment = document.createDocumentFragment();
    let discovered = 0;
    for (const entry of ENCOUNTER_CATALOG) {
      const saved = entries[entry.id];
      const found = Number.isFinite(saved?.count) && saved.count >= 1;
      if (found) discovered++;
      const mystery = entry.id === 'bigfoot' && !found;
      const item = document.createElement('li');
      item.className = `journal-entry${found ? ' discovered' : ''}${mystery ? ' mystery' : ''}`;
      item.dataset.kind = entry.id;
      const symbol = entry.category === 'Wildlife' ? icons.leaf : entry.category === 'Places' ? icons.mountain : entry.category === 'People' ? icons.compass : icons.journal;
      item.innerHTML = `<div class="journal-entry-heading"><span class="journal-entry-symbol" aria-hidden="true">${symbol}</span><span class="journal-entry-category"></span><span class="journal-entry-status"></span></div><h3></h3><p class="journal-entry-note"></p><p class="journal-entry-meta"></p>`;
      el(item, '.journal-entry-category').textContent = mystery ? 'Unconfirmed' : entry.category;
      el(item, '.journal-entry-status').textContent = found ? `${formatScore(saved.count)} ${saved.count === 1 ? 'sighting' : 'sightings'}` : 'Unseen';
      el(item, 'h3').textContent = mystery ? 'A presence in the trees' : entry.name;
      el(item, '.journal-entry-note').textContent = found ? entry.description : mystery ? 'There are stories about these woods. Look beyond the unusual tracks on a quiet bank.' : entry.hint;
      el(item, '.journal-entry-meta').textContent = found
        ? `First at ${distanceLabel(saved.firstDistance)} · Latest at ${distanceLabel(saved.lastDistance)}`
        : 'Keep exploring the river';
      fragment.append(item);
    }
    list.replaceChildren(fragment);
    this.cache['journal-progress-label'].textContent = `${discovered} / ${ENCOUNTER_CATALOG.length}`;
    this.cache['journal-progress'].style.transform = `scaleX(${discovered / ENCOUNTER_CATALOG.length})`;
    el(this.element, '.journal-progress').setAttribute('aria-valuenow', String(discovered));
    this.element.querySelectorAll('.journal-button').forEach(button => {
      const action = button.classList.contains('hud-journal') ? 'Pause and open field journal' : 'Open field journal';
      button.setAttribute('aria-label', `${action}, ${discovered} of ${ENCOUNTER_CATALOG.length} notes discovered`);
    });
  }

  clearSighting() {
    clearTimeout(this.sightingTimer);
    this.sightingTimer = null;
    this.activeSighting = null;
    this.pendingSighting = null;
    this.cache['sighting-card']?.classList.remove('visible');
    if (this.cache['sighting-announcement']) this.cache['sighting-announcement'].textContent = '';
  }

  showSighting(event) {
    const entry = encounterByKind.get(event?.kind);
    if (!entry || this.screen !== 'playing') return;
    if (this.activeSighting && sightingPriority(entry.rarity) <= sightingPriority(this.activeSighting.rarity)) {
      // A bounded queue keeps a common sighting from replacing a rare moment.
      // Generation spaces encounters well apart; retain at most the next note.
      if (!this.pendingSighting || sightingPriority(entry.rarity) >= sightingPriority(encounterByKind.get(this.pendingSighting.kind).rarity)) this.pendingSighting = event;
      return;
    }
    clearTimeout(this.sightingTimer);
    this.activeSighting = entry;
    const card = this.cache['sighting-card'];
    card.dataset.rarity = entry.rarity;
    const first = this.journal.entries?.[entry.id]?.count === 1;
    this.cache['sighting-kicker'].textContent = entry.rarity === 'legendary' ? 'A RIVER LEGEND' : entry.rarity === 'rare' ? 'AN UNUSUAL FIND' : first ? 'NEW FIELD NOTE' : 'ALONG THE RIVER';
    this.cache['sighting-name'].textContent = entry.name;
    const distance = Number.isFinite(event.distance) ? Math.max(0, event.distance) : 0;
    this.cache['sighting-location'].textContent = `${event.side === 1 ? 'Left bank' : 'Right bank'} · ${distanceLabel(distance)}`;
    this.cache['sighting-announcement'].textContent = `${entry.name}. ${this.cache['sighting-location'].textContent}. Saved in your field journal.`;
    card.classList.add('visible');
    this.sightingTimer = setTimeout(() => {
      card.classList.remove('visible');
      this.activeSighting = null;
      const next = this.pendingSighting;
      this.pendingSighting = null;
      if (next) this.showSighting(next);
    }, entry.rarity === 'legendary' ? 6200 : 4200);
  }

  showResults(state, records = this.records, outcome = null) {
    this.setRecords(records);
    this.setRunSightings(state.sightings ?? this.runSightings);
    this.cache['result-distance'].innerHTML = formatDistance(state.distance);
    this.cache['result-score'].textContent = formatScore(state.score);
    this.cache['result-gates'].textContent = state.gates || 0;
    this.cache['result-misses'].textContent = state.nearMisses || 0;
    this.riverConditions.results(state, this.trial);
    this.cache['result-title'].innerHTML = 'What a<br>way to go.';
    this.cache['result-distance-label'].textContent = 'OF WILD WATER BEHIND YOU';
    this.cache['result-global-record'].hidden = Boolean(this.trial);
    this.cache['trial-result-card'].hidden = !this.trial;
    if (this.trial) {
      this.showTrialResult(state, outcome);
      this.setScreen('results');
      return;
    }
    const competitive = state.mode === 'expedition';
    const isBest = competitive && outcome && state.distance > outcome.previousRecords.bestDistance;
    this.cache['result-eyebrow'].textContent = isBest ? 'A NEW HORIZON. A NEW PERSONAL BEST.' : 'EVERY RIVER HAS A STORY';
    this.cache['result-record'].textContent = !competitive ? 'Free paddle · competitive records unchanged' :
      isBest ? 'Your longest expedition yet.' : 'Personal best: ' + distanceLabel(records.bestDistance || 0);
    const route = outcome?.route;
    this.cache['result-course-record'].hidden = !route;
    this.cache['result-ghost-status'].hidden = !outcome?.ghostSaved;
    if (route) {
      const { previous, current } = route;
      const improvements = previous ? [
        current.bestDistance > previous.bestDistance ? 'distance' : '',
        current.bestScore > previous.bestScore ? 'score' : '',
        current.bestGates > previous.bestGates ? 'gates' : '',
      ].filter(Boolean) : [];
      this.cache['result-course-message'].textContent = !previous ? 'Your first expedition on this course' :
        improvements.length ? 'New course best · ' + improvements.join(' / ') : 'Your course record stands';
      this.cache['result-course-stats'].textContent = distanceLabel(current.bestDistance) + ' · ' +
        formatScore(current.bestScore) + ' points · ' + formatScore(current.bestGates) + ' gates · ' +
        formatScore(current.attempts) + (current.attempts === 1 ? ' outing' : ' outings');
    }
    this.setScreen('results');
  }

  showTrialResult(state, outcome) {
    const result = outcome?.result;
    const record = outcome?.trial;
    const finished = result?.status === 'finished';
    const rank = result?.medal ?? 0;
    this.cache['result-eyebrow'].textContent = this.trial.name.toUpperCase() + ' · RIVER TRIALS';
    this.cache['result-title'].textContent = finished ? 'Across the line.' : result?.status === 'wrecked' ? 'River won this one.' : 'Trial interrupted.';
    this.cache['result-distance-label'].textContent = 'OF ' + this.trial.distance + ' M COURSE';
    if (finished) this.cache['result-distance'].innerHTML = formatDistance(this.trial.distance);
    this.cache['result-course-record'].hidden = true;
    this.cache['trial-result-medal'].dataset.medal = rank;
    this.cache['trial-result-rank'].textContent = rank ? MEDALS[rank].toUpperCase() + ' MEDAL' : finished ? 'FINISHED · NO MEDAL' : 'NO MEDAL';
    this.cache['trial-result-detail'].textContent = finished ?
      (this.trial.metric === 'time' ? (result.elapsedMs / 1000).toFixed(2) + ' s elapsed' :
        metricLabel(this.trial, result.metric) + ' · ' + (result.elapsedMs / 1000).toFixed(2) + ' s elapsed') :
      result?.status === 'wrecked' ? 'Bring your hull across the finish to qualify.' : 'Incomplete trials do not count toward medal records.';
    this.cache['trial-result-best'].textContent = record?.current.bestMetric != null ?
      'Course best: ' + MEDALS[record.current.medal] + ' · ' + metricLabel(this.trial, record.current.bestMetric) : 'Try again to establish a course best.';
    this.cache['trial-result-ghost'].hidden = !outcome?.ghostSaved;
  }

  setSettings(settings = {}) {
    this.settings = { ...this.settings, ...settings };
    const { quality, lighting, headlamp, volume, muted, shake, ghost } = this.settings;
    el(this.element, '#quality-setting').value = quality;
    el(this.element, '#lighting-setting').value = lighting;
    el(this.element, '#headlamp-setting').checked = headlamp;
    const lamp=el(this.element,'[data-action="headlamp"]');
    lamp.hidden=lighting!=='night';lamp.setAttribute('aria-pressed',String(headlamp));
    lamp.setAttribute('aria-label',headlamp?'Turn headlamp off':'Turn headlamp on');
    this.element.dataset.lighting = lighting;
    el(this.element, '[data-value="lighting-edition"]').textContent = lighting === 'night' ? 'A MOONLIT EXPEDITION' : 'A WHITEWATER EXPEDITION';
    el(this.element, '#volume-setting').value = Math.round(volume * 100);
    el(this.element, '#volume-output').textContent = `${Math.round(volume * 100)}%`;
    el(this.element, '#mute-setting').checked = muted;
    el(this.element, '#shake-setting').checked = shake;
    el(this.element, '#ghost-setting').checked = ghost;
    this.element.classList.toggle('reduced-motion', !shake);
    this.element.querySelectorAll('[data-action="mute"]').forEach(button => {
      button.innerHTML = `${muted ? icons.muted : icons.volume}<span>${muted ? 'SOUND IS OFF' : 'THE SOUND OF THE WILD'}</span>`;
      button.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
      button.setAttribute('aria-pressed', String(muted));
    });
  }

  setLoading(progress = 0, label = 'Finding the river…') {
    this.cache['loading-progress'].style.transform = `scaleX(${Math.max(0, Math.min(1, progress))})`;
    this.cache['loading-label'].textContent = label;
    if (progress >= 1) {
      this.ready = true;
      this.element.querySelectorAll('.launch-actions button').forEach(button => button.disabled = false);
      el(this.element, '.loading-screen').classList.add('loaded');
      setTimeout(() => { el(this.element, '.loading-screen').hidden = true; }, 600);
      this.routePlanner.openIncoming();
    }
  }

  notify(text, type = 'info') {
    clearTimeout(this.noticeTimer);
    const toast = this.screen === 'playing' ? this.cache['run-notice'] : el(this.element, '.toast');
    this.element.querySelectorAll('.run-notice, .toast').forEach(node => node.classList.remove('visible'));
    toast.textContent = text;
    toast.dataset.type = type;
    requestAnimationFrame(() => toast.classList.add('visible'));
    this.noticeTimer = setTimeout(() => toast.classList.remove('visible'), type === 'biome' ? 3400 : 2200);
    if (type === 'hit' && this.settings.shake) {
      const flash = el(this.element, '.damage-flash');
      flash.classList.remove('flash');
      void flash.offsetWidth;
      flash.classList.add('flash');
    }
  }

  showError(message) {
    this.closeDialog();
    el(this.element, '.loading-screen').hidden = true;
    this.cache['error-message'].textContent = message;
    el(this.element, '.error-screen').hidden = false;
  }
}
