import { clamp, riverCenter, riverWidth } from '../game/river.js';
import { GAME } from '../game/simulation.js';
import { hazardExtent, rapidLineAt } from '../game/whitewater.js';

// A straightened, boat-up view of the live course. Negative lane = screen-left
// (the chase camera looks along +Z). This is a reading aid, never an autopilot.
const TYPES = new Set(['gate', 'energy', 'rock', 'log', 'strainer', 'sweeper', 'whirlpool', 'wave']);
const NAMES = { rock: 'Rock', log: 'Driftwood', strainer: 'Strainer', sweeper: 'Sweeper', whirlpool: 'Whirlpool', wave: 'Standing wave' };
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const laneAt = (x, z) => (riverCenter(z) - x) / riverWidth(z);
const metres = value => Math.max(0, Math.ceil(value)) + ' m';
const direction = (delta, tolerance) => Math.abs(delta) <= tolerance ? 'aligned' : delta < 0 ? 'left' : 'right';

export function scoutRange(state = {}) {
  // More warning at speed, but a shorter sight horizon in thick mist.
  return Math.round(clamp(60 + finite(state.speed) * 1.25, 70, 105) *
    (1 - .38 * clamp(finite(state.weather?.fog), 0, 1)));
}

function courseMarker(object, z) {
  const at = object.z, width = riverWidth(at);
  const lane = laneAt(object.x, at);
  const extent = object.type === 'gate' ? Math.max(0, finite(object.width) / 2) :
    object.type === 'energy' ? Math.max(0, finite(object.radius, .55)) : Math.max(0, finite(hazardExtent(object)));
  // A sweeper's present position is NOT the boundary of its moving timber.
  const envelopeLane = laneAt(object.type === 'sweeper' ? finite(object.baseX, object.x) : object.x, at);
  return { id: object.id, type: object.type, distance: at - z, lane,
    left: envelopeLane - extent / width, right: envelopeLane + extent / width,
    boatMargin: GAME.boatRadius / width };
}

function rapidSamples(rapid, z, range) {
  const from = Math.max(z, rapid.start), to = Math.min(z + range, rapid.end);
  const steps = Math.max(1, Math.ceil((to - from) / 4));
  const samples = [];
  for (let i = 0; i <= steps; i++) {
    const at = from + (to - from) * i / steps;
    const lane = laneAt(rapidLineAt(rapid, at), at);
    const half = rapid.lineWidth / (2 * riverWidth(at));
    samples.push({ distance: at - z, lane, left: lane - half, right: lane + half });
  }
  return samples;
}

/** Derive only from the simulation's live objects/rapids; never spawn, mutate,
 * consume events, or advance the run. Pass a trial finish to clip the chart. */
export function scoutModel(state, objects = [], finishDistance = Infinity) {
  if (!state || state.ruleset === 'classic' || !Number.isFinite(state.z) || !Number.isFinite(state.x)) return null;
  const z = state.z, remaining = finishDistance - z;
  if (remaining <= 0) return null;
  const horizon = scoutRange(state), range = Math.min(horizon, remaining);
  const finish = remaining <= horizon;
  const boat = clamp(laneAt(state.x, z), -1, 1);
  const markers = objects.filter(o => TYPES.has(o.type) && !o.passed && !o.hit &&
    Number.isFinite(o.x) && Number.isFinite(o.z) && o.z > z && o.z <= z + range)
    .map(o => courseMarker(o, z)).sort((a, b) => a.distance - b.distance);
  const rapids = (state.rapids || []).filter(r => !r.cleared && r.end >= z && r.start <= z + range)
    .sort((a, b) => a.start - b.start);
  const bands = rapids.map(rapid => rapidSamples(rapid, z, range));
  const gate = markers.find(m => m.type === 'gate');
  const rapid = rapids[0];
  let target = null;
  if (gate && (gate.distance <= 24 || !rapid)) {
    target = { kind: 'Gate', lane: gate.lane, distance: gate.distance, tolerance: 1.15 / riverWidth(z + gate.distance) };
  } else if (rapid) {
    const active = rapid.start <= z;
    const at = active ? Math.min(rapid.end, z + range, z + clamp(finite(state.speed) * .9, 8, 20)) : rapid.start;
    target = { kind: active ? 'Clean line' : 'Entry', lane: laneAt(rapidLineAt(rapid, at), at),
      distance: at - z, tolerance: rapid.lineWidth * .3 / riverWidth(at) };
  }
  // This is a current-lane warning, not a collision prediction. We intentionally
  // use the full lateral hazard envelope and do not suggest an unverified gap.
  const warningRange = Math.min(range, clamp(finite(state.speed) * 2, 18, 35));
  const threat = markers.find(m => NAMES[m.type] && m.distance <= warningRange &&
    boat >= m.left - m.boatMargin && boat <= m.right + m.boatMargin);
  let cue;
  if (threat) {
    const wave = threat.type === 'wave';
    cue = { tone: wave ? 'wave' : 'hazard',
      title: wave ? (state.bracing ? 'Wave in your lane' : 'Brace for wave') :
        threat.type === 'sweeper' ? 'Moving timber ahead' : NAMES[threat.type] + ' in your lane',
      detail: metres(threat.distance) + (wave ? ' ahead · hold steady' : ' ahead · choose a gap') };
  } else if (target) {
    const side = direction(target.lane - boat, target.tolerance);
    cue = { tone: 'target', title: target.kind + ' ' + side,
      detail: metres(target.distance) + (target.kind === 'Entry' ? ' to rapid' : target.kind === 'Gate' ? ' to gate' : ' look-ahead') };
  } else {
    cue = { tone: 'neutral', title: finish ? 'Finish ahead' : 'Read the water',
      detail: finish ? metres(range) + ' to finish' : 'Watch the next bend' };
  }
  return { range, boat, markers, bands, target, threat, finish, cue };
}

// Fixed chart geometry, with the kayak at the bottom and downstream at the top.
// All generated SVG values are numeric; names and player content never enter it.
const X = lane => (62 + clamp(lane, -1, 1) * 53).toFixed(1);
const Y = (distance, range) => (91 - clamp(distance / range, 0, 1) * 84).toFixed(1);
const points = (samples, key, range) => samples.map(s => X(s[key]) + ' ' + Y(s.distance, range)).join(' L ');
export function scoutDrawing(model) {
  if (!model) return '';
  const { range, boat, markers, bands, threat, finish } = model;
  let svg = '<rect class="scout-water" x="9" y="7" width="106" height="84" rx="2"/>' +
    '<path class="scout-grid" d="M9 28H115 M9 49H115 M9 70H115 M62 7V91"/>' +
    '<path class="scout-banks" d="M9 7V91 M115 7V91"/>';
  for (const band of bands) {
    svg += '<path class="scout-band" d="M ' + points(band, 'left', range) + ' L ' +
      points([...band].reverse(), 'right', range) + ' Z"/><path class="scout-line-path" d="M ' + points(band, 'lane', range) + '"/>';
  }
  svg += '<path class="scout-heading-line" d="M' + X(boat) + ' 91V7"/>';
  for (const marker of markers) {
    const x = X(marker.lane), y = Y(marker.distance, range), left = X(marker.left), right = X(marker.right);
    if (marker.type === 'gate') {
      svg += '<path class="scout-gate" d="M' + left + ' ' + y + 'H' + right + '"/>' +
        '<circle class="scout-gate-post" cx="' + left + '" cy="' + y + '" r="2.2"/><circle class="scout-gate-post" cx="' + right + '" cy="' + y + '" r="2.2"/>';
    } else if (marker.type === 'energy') {
      svg += '<rect class="scout-energy" x="-2.4" y="-2.4" width="4.8" height="4.8" transform="translate(' + x + ' ' + y + ') rotate(45)"/>';
    } else {
      const kind = marker.type === 'wave' ? 'wave' : marker.type === 'sweeper' ? 'sweeper' : 'hazard';
      const danger = marker === threat ? ' scout-threat' : '';
      svg += '<path class="scout-object scout-' + kind + danger + '" d="M' + left + ' ' + y + 'H' + right + '"/>';
      if (marker.type === 'whirlpool') svg += '<circle class="scout-whirlpool" cx="' + x + '" cy="' + y + '" r="3.2"/>';
      else if (marker.type === 'sweeper') svg += '<circle class="scout-timber" cx="' + x + '" cy="' + y + '" r="2"/>';
    }
  }
  if (finish) svg += '<path class="scout-finish" d="M9 7H115"/>';
  return svg + '<path class="scout-boat" d="M0 -5L4 4L0 2L-4 4Z" transform="translate(' + X(boat) + ' 91)"/>';
}

export function scoutMarkup() {
  return '<div class="river-scout" data-river="scout" hidden aria-label="Downstream scout">' +
    '<svg class="scout-map" viewBox="0 0 124 100" aria-hidden="true"><g data-river="scout-drawing"></g></svg>' +
    '<div class="scout-copy"><div class="scout-heading"><span>RIVER SCOUT</span><strong data-river="scout-range"></strong></div>' +
    '<strong class="scout-title" data-river="scout-title"></strong><span class="scout-detail" data-river="scout-detail"></span>' +
    '<span class="scout-legend"><i></i> LINE <i></i> HAZARDS <i></i> WAVES</span></div></div>';
}
