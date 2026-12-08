import { scoutModel, ScoutChart, scoutMarkup } from './river-scout.js';

/** HUD presentation stays separate from the authoritative river simulation. */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const roman = ['', 'I', 'II', 'III', 'IV', 'V'];
const svg = content => `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">${content}</svg>`;
const weatherIcons = {
  clear: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>'),
  rain: svg('<path d="M6 14a4 4 0 0 1-.4-8 6 6 0 0 1 11.4 1A3.5 3.5 0 0 1 18 14H6ZM7 18l-1 3m6-3-1 3m6-3-1 3"/>'),
  storm: svg('<path d="M6 14a4 4 0 0 1-.4-8 6 6 0 0 1 11.4 1A3.5 3.5 0 0 1 18 14h-2M12 12l-4 6h4l-1 4 5-7h-4l1-3Z"/>'),
  fog: svg('<path d="M4 7h13M7 12h14M3 17h14M19 7h2M3 12h1M20 17h1"/>'),
  wind: svg('<path d="M3 8h12a3 3 0 1 0-3-3M3 12h16a2 2 0 1 1-2 2M3 16h7a3 3 0 1 1-3 3"/>'),
};

export const RIVER_OBJECTIVES = Object.freeze([
  Object.freeze({ id: 'clean-gates', label: 'Thread 5 perfect gates', metric: 'cleanGates', target: 5, result: 'Precision paddler' }),
  Object.freeze({ id: 'clean-rapids', label: 'Clear 3 rapids cleanly', metric: 'cleanRapids', target: 3, result: 'Whitewater reader' }),
  Object.freeze({ id: 'perfect-braces', label: 'Time 2 perfect braces', metric: 'perfectBraces', target: 2, result: 'Hold your nerve' }),
]);

export function riverObjectives(state = {}) {
  return RIVER_OBJECTIVES.map(objective => {
    const count = Math.max(0, Math.floor(finite(state[objective.metric])));
    return { ...objective, count, progress: Math.min(count, objective.target), complete: count >= objective.target };
  });
}

/** Positive world X is screen-left in the downstream chase camera. */
export function rapidLineHint(state = {}) {
  const rapid = state.rapid;
  if (!rapid || !Number.isFinite(rapid.lineX) || !Number.isFinite(state.x)) return '';
  const delta = rapid.lineX - state.x;
  const tolerance = Math.max(.6, finite(rapid.lineWidth, 3) * .3);
  return Math.abs(delta) <= tolerance ? 'ON THE CLEAN LINE' : delta > 0 ? '← MOVE LEFT TO THE LINE' : 'MOVE RIGHT TO THE LINE →';
}

export function weatherPresentation(weather = {}) {
  const rain = finite(weather.rain), fog = finite(weather.fog), storm = finite(weather.storm), wind = finite(weather.wind);
  const icon = (weather.id === 'storm' && storm > .25) || storm > .55 ? 'storm' :
    weather.id === 'wind' ? 'wind' : rain > .12 ? 'rain' : fog > .28 ? 'fog' : Math.abs(wind) > .55 ? 'wind' : 'clear';
  const effect = storm > .4 ? 'STRONG CROSSWINDS' : fog > .32 ? 'REDUCED VISIBILITY' : rain > .35 ? 'HEAVY RAIN' : Math.abs(wind) > .3 ? 'CROSSWIND' : 'OPEN WATER';
  const forecast = weather.nextName ? `${weather.nextName} · ${Math.max(0, Math.ceil(finite(weather.distanceToChange)))} m` : 'Watch the river ahead';
  return { icon, effect, forecast };
}

export function riverConditionsMarkup() {
  return `
    <aside class="river-conditions" data-river="console" hidden aria-label="River conditions and upcoming rapids">
      <div class="river-weather">
        <span class="weather-symbol" data-river="weather-icon"></span>
        <div class="weather-reading"><strong data-river="weather-name"></strong><span data-river="weather-effect"></span></div>
        <span class="weather-live"><i></i> LIVE</span>
      </div>
      <div class="weather-forecast"><span>FORECAST</span><strong data-river="weather-next"></strong></div>
      ${scoutMarkup()}
      <div class="rapid-instrument" data-river="rapid">
        <div class="rapid-heading"><span class="rapid-class" data-river="rapid-grade"></span><span data-river="rapid-phase"></span><strong data-river="rapid-distance"></strong></div>
        <strong class="rapid-name" data-river="rapid-name"></strong>
        <p class="rapid-cue" data-river="rapid-cue"></p>
        <div class="rapid-line" data-river="rapid-line"></div>
        <div class="rapid-progress" data-river="rapid-progress" aria-hidden="true"><i data-river="rapid-progress-fill"></i></div>
        <div class="stability-instrument" data-river="stability" hidden>
          <div class="stability-heading"><span data-river="stability-label">STABILITY</span><strong data-river="stability-value"></strong></div>
          <div class="stability-track" role="progressbar" aria-label="Kayak stability" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" data-river="stability-track"><i data-river="stability-fill"></i></div>
          <span class="brace-prompt" data-river="brace-prompt"></span>
        </div>
      </div>
      <div class="river-challenge" data-river="challenge" hidden><div class="challenge-heading"><span>THIS DESCENT</span><div class="challenge-marks" data-river="challenge-marks" aria-label="River challenges"></div><strong data-river="challenge-total"></strong></div><div class="challenge-current"><span data-river="challenge-label"></span><strong data-river="challenge-count"></strong></div></div>
    </aside>
    <div class="river-announcement" data-river="announcement" role="status" aria-live="polite" aria-atomic="true"></div>`;
}

export function riverResultsMarkup() {
  return `<div class="result-whitewater" data-river="results" hidden><span class="route-label">YOUR WHITEWATER LOG</span><div class="whitewater-stats"><div><strong data-river="result-rapids">0</strong><span>RAPIDS CLEARED</span></div><div><strong data-river="result-clean">0</strong><span>CLEAN DESCENTS</span></div><div><strong data-river="result-braces">0</strong><span>PERFECT BRACES</span></div></div><div class="result-challenges" data-river="result-challenges"></div></div>`;
}

export class RiverConditions {
  constructor(root, notify) {
    this.root = root;
    this.notify = notify;
    this.nodes = Object.fromEntries([...root.querySelectorAll('[data-river]')].map(node => [node.dataset.river, node]));
    this.completed = new Set();
    this.chart = new ScoutChart(this.nodes['scout-drawing']);
    this.scoutAnnouncement = null;
    this.lastScoutAnnouncement = -Infinity;
    this.previousElapsed = Infinity;
    this.runKey = null;
    this.weatherIcon = null;
    this.touchLayout = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse), (max-width: 700px)') : null;
    this.nodes['challenge-marks'].innerHTML = RIVER_OBJECTIVES.map(objective => `<i data-objective="${objective.id}" title="${objective.label}"></i>`).join('');
  }

  text(name, value) {
    const node = this.nodes[name];
    if (node.textContent !== String(value)) node.textContent = value;
  }

  reset() {
    this.completed.clear();
    this.chart.update(null);
    this.scoutAnnouncement = null;
    this.lastScoutAnnouncement = -Infinity;
    this.text('scout-announcement', '');
    this.text('announcement', '');
  }

  update(state, { trial = null, controller = false, objects = [] } = {}) {
    const available = Boolean(state.weather) && state.ruleset !== 'classic';
    this.nodes.console.hidden = !available;
    this.root.classList.toggle('has-river-conditions', available);
    this.root.classList.toggle('in-rapid', available && Boolean(state.rapid));
    this.root.classList.toggle('is-bracing', available && Boolean(state.bracing));
    if (!available) { this.nodes.scout.hidden = true; this.chart.update(null); return; }
    const elapsed = finite(state.elapsed), key = `${state.seed}:${state.ruleset}:${state.mode}`;
    if (this.runKey !== key || elapsed < this.previousElapsed || elapsed === 0 && this.previousElapsed !== 0) this.reset();
    this.runKey = key;
    this.previousElapsed = elapsed;
    const weather = state.weather, view = weatherPresentation(weather);
    if (view.icon !== this.weatherIcon) {
      this.nodes['weather-icon'].innerHTML = weatherIcons[view.icon];
      this.weatherIcon = view.icon;
    }
    this.nodes.console.dataset.weather = view.icon;
    this.text('weather-name', weather.name || 'Clear skies');
    this.text('weather-effect', view.effect);
    this.text('weather-next', view.forecast);
    const scout = scoutModel(state, objects, trial?.distance ?? Infinity);
    const active = state.rapid, upcoming = state.nextRapid, rapid = active || upcoming;
    this.nodes.rapid.hidden = !rapid;
    this.nodes.console.dataset.rapid = active ? 'active' : 'ahead';
    if (rapid) {
      const grade = clamp(Math.round(finite(rapid.grade, 2)), 2, 5);
      this.nodes.rapid.dataset.grade = grade;
      this.text('rapid-grade', 'CLASS ' + roman[grade]);
      this.text('rapid-phase', active ? 'IN THE RAPID' : 'DOWNSTREAM');
      this.text('rapid-distance', Math.max(0, Math.ceil(active ? finite(rapid.end) - finite(state.distance) : finite(rapid.distance))) + ' m');
      this.text('rapid-name', rapid.name || 'Whitewater');
      this.text('rapid-cue', rapid.cue || 'Read the current. Find your line.');
      this.nodes['rapid-line'].hidden = Boolean(scout);
      if (!scout) this.text('rapid-line', active ? rapidLineHint(state) : 'SCOUT YOUR ENTRY');
      this.nodes['rapid-progress'].hidden = !active;
      this.nodes['rapid-progress-fill'].style.transform = `scaleX(${clamp(finite(active?.progress), 0, 1)})`;
    }
    this.nodes.stability.hidden = !active;
    if (active) {
      const stability = clamp(Math.round(finite(state.stability, 100)), 0, 100);
      this.nodes.stability.dataset.level = stability < 35 ? 'critical' : stability < 65 ? 'low' : 'steady';
      this.text('stability-label', state.bracing ? 'BRACE ENGAGED' : 'STABILITY');
      this.text('stability-value', stability + '%');
      this.nodes['stability-fill'].style.transform = `scaleX(${stability / 100})`;
      this.nodes['stability-track'].setAttribute('aria-valuenow', String(stability));
      this.text('brace-prompt', state.bracing ? 'Brace engaged · steer gently' : controller ? 'LT / L2 · brace' : this.touchLayout?.matches ? 'Hold BRACE' : 'S / ↓ · brace');
    }
    this.nodes.scout.hidden = !scout;
    this.chart.update(scout);
    if (scout) {
      const cue = scout.cue;
      this.nodes.scout.dataset.tone = cue.tone;
      this.nodes.scout.dataset.urgent = String(Boolean(cue.urgent));
      this.nodes.scout.dataset.direction = cue.direction || '';
      this.text('scout-range', Math.ceil(scout.range) + ' m');
      this.text('scout-title', cue.title);
      this.text('scout-detail', cue.detail);
      // Speak important changes, never every metre or every chart frame.
      if (cue.urgent && cue.key !== this.scoutAnnouncement && elapsed - this.lastScoutAnnouncement >= .8) {
        this.scoutAnnouncement = cue.key;
        this.lastScoutAnnouncement = elapsed;
        this.text('scout-announcement', cue.title + '. ' + cue.detail);
      }
    }
    const objectives = riverObjectives(state), showChallenges = !trial && state.mode !== 'zen';
    this.nodes.challenge.hidden = !showChallenges;
    if (showChallenges) {
      const total = objectives.filter(objective => objective.complete).length;
      this.text('challenge-total', `${total} / ${objectives.length}`);
      const next = objectives.find(objective => !objective.complete);
      this.text('challenge-label', next ? next.label : 'All three challenges complete');
      this.text('challenge-count', next ? `${next.progress} / ${next.target}` : '✓');
      for (const objective of objectives) {
        const mark = this.nodes['challenge-marks'].querySelector(`[data-objective="${objective.id}"]`);
        mark.classList.toggle('complete', objective.complete);
        if (objective.complete && !this.completed.has(objective.id)) {
          this.completed.add(objective.id);
          this.notify(`${objective.result} · challenge complete`, 'challenge');
        }
      }
      this.nodes['challenge-marks'].setAttribute('aria-label', `${total} of ${objectives.length} river challenges complete`);
    }
  }

  event(event) {
    if (!event || this.nodes.console.hidden) return;
    const grade = roman[clamp(Math.round(finite(event.grade, 2)), 2, 5)];
    if (event.type === 'rapid-warning') {
      this.text('announcement', `${event.name || 'Rapid'} ahead. Class ${grade}. ${event.cue || 'Scout your line.'}`);
    } else if (event.type === 'rapid-start') {
      this.text('announcement', `${event.name || 'Rapid'}. Class ${grade}. Brace before waves and follow the clean line.`);
    } else if (event.type === 'rapid-clear') {
      this.notify(`${event.clean ? 'Clean descent' : 'Rapid cleared'}${event.value ? ` +${event.value}` : ''}`, 'rapid');
    } else if (event.type === 'perfect-brace') {
      this.notify(`Perfect brace${event.value ? ` +${event.value}` : ''}`, 'brace');
    } else if (event.type === 'weather') {
      this.text('announcement', `${event.name || 'Weather changing'}. Watch visibility and crosswinds.`);
    }
  }

  results(state, trial) {
    const available = Boolean(state.weather) && state.ruleset !== 'classic';
    this.nodes.results.hidden = !available;
    if (!available) return;
    for (const [node, metric] of [['result-rapids', 'rapidsCleared'], ['result-clean', 'cleanRapids'], ['result-braces', 'perfectBraces']]) this.text(node, Math.max(0, Math.floor(finite(state[metric]))));
    const list = this.nodes['result-challenges'];
    list.replaceChildren();
    list.hidden = Boolean(trial) || state.mode === 'zen';
    if (list.hidden) return;
    for (const objective of riverObjectives(state)) {
      const item = document.createElement('span');
      item.className = objective.complete ? 'complete' : '';
      item.textContent = `${objective.complete ? '✓' : '○'} ${objective.result} · ${objective.progress}/${objective.target}`;
      list.append(item);
    }
  }
}
