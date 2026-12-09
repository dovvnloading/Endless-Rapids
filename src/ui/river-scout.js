import { clamp, riverCenter, riverWidth } from '../game/river.js';
import { GAME } from '../game/simulation.js';
import { rapidLineAt } from '../game/whitewater.js';

// Fixed, boat-up chart: negative lane is screen-left. Only the visible horizon
// moves, never the scale. Everything is derived from the live simulation.
export const SCOUT_SCALE = 120;
const TYPES = new Set(['gate', 'energy', 'rock', 'log', 'strainer', 'sweeper', 'whirlpool', 'wave']);
const NAMES = { rock: 'Rock', log: 'Driftwood', strainer: 'Strainer', sweeper: 'Sweeper', whirlpool: 'Whirlpool', wave: 'Standing wave' };
const CAPSULES = new Set(['log', 'strainer', 'sweeper', 'wave']);
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const laneAt = (x, z) => (riverCenter(z) - x) / riverWidth(z);
const metres = value => Math.max(0, Math.ceil(value)) + ' m';
const direction = (delta, tolerance) => Math.abs(delta) <= tolerance ? 'aligned' : delta < 0 ? 'left' : 'right';

export function scoutRange(state = {}) {
  const visibility = clamp(finite(state.weather?.visibility,
    1 - .58 * clamp(finite(state.weather?.fog), 0, 1) - .14 * clamp(finite(state.weather?.rain), 0, 1)), .42, 1);
  return Math.round(clamp(92 + finite(state.speed) * 1.6, 98, SCOUT_SCALE) * visibility);
}

// Vertical slice through a collision capsule, inflated by the boat radius.
// The lane is sampled at the hazard's centre; future steering, wind and
// changing bank width are deliberately NOT predicted. For moving timber
// use the entire conservative swing instead of a falsely exact forecast.
function capsuleSlice(dx, half, angle, radius) {
  const cos = Math.cos(angle), sin = Math.sin(angle), pieces = [];
  const interval = (a, b, limit) => Math.abs(a) < 1e-8 ?
    (Math.abs(b) <= limit ? [-Infinity, Infinity] : null) :
    [Math.min((-limit - b) / a, (limit - b) / a), Math.max((-limit - b) / a, (limit - b) / a)];
  const along = interval(sin, cos * dx, half), across = interval(cos, -sin * dx, radius);
  if (along && across) {
    const low = Math.max(along[0], across[0]), high = Math.min(along[1], across[1]);
    if (low <= high) pieces.push([low, high]);
  }
  for (const sign of [-1, 1]) {
    const offset = dx - sign * half * cos;
    if (Math.abs(offset) > radius) continue;
    const reach = Math.sqrt(Math.max(0, radius * radius - offset * offset));
    const centre = sign * half * sin;
    pieces.push([centre - reach, centre + reach]);
  }
  return pieces.length ? [Math.min(...pieces.map(p => p[0])), Math.max(...pieces.map(p => p[1]))] : null;
}

function markerFor(object, z, boat, range) {
  const at = object.z, width = riverWidth(at), distance = at - z;
  const lane = laneAt(object.x, at), type = object.type;
  const radius = Math.max(0, finite(object.radius, .55));
  const half = CAPSULES.has(type) ? Math.max(0, finite(object.length)) / 2 : 0;
  const angle = finite(object.rotation), moving = type === 'sweeper';
  const amplitude = moving ? Math.max(0, finite(object.amplitude)) : 0;
  const baseLane = moving ? laneAt(finite(object.baseX, object.x), at) : lane;
  const spanX = type === 'gate' ? Math.max(0, finite(object.width)) / 2 :
    moving ? half + radius + amplitude : Math.abs(Math.cos(angle)) * half + radius;
  const spanZ = moving ? Math.min(1, Math.abs(Math.sin(finite(object.baseRotation, angle))) + .16) * half + radius :
    Math.abs(Math.sin(angle)) * half + radius;
  const hazard = Boolean(NAMES[type]);
  const front = distance - (hazard ? spanZ : 0), back = distance + (hazard ? spanZ : 0);
  if (back <= 0 || front > range) return null;
  const left = baseLane - spanX / width, right = baseLane + spanX / width;
  let contact = null;
  if (hazard) {
    const dx = (lane - boat) * width;
    const slice = moving ?
      (boat >= left - GAME.boatRadius / width && boat <= right + GAME.boatRadius / width ?
        [-spanZ - GAME.boatRadius, spanZ + GAME.boatRadius] : null) :
      capsuleSlice(dx, half, angle, radius + GAME.boatRadius);
    if (slice && distance + slice[1] >= 0 && distance + slice[0] <= range) contact = Math.max(0, distance + slice[0]);
  }
  return { id: object.id, type, distance, lane, left, right, front, back, contact };
}

function rapidSamples(rapid, z, range) {
  const from = Math.max(z, rapid.start), to = Math.min(z + range, rapid.end);
  const steps = Math.max(1, Math.ceil((to - from) / 4)), samples = [];
  for (let i = 0; i <= steps; i++) {
    const at = from + (to - from) * i / steps;
    const lane = laneAt(rapidLineAt(rapid, at), at), half = rapid.lineWidth / (2 * riverWidth(at));
    samples.push({ distance: at - z, lane, left: lane - half, right: lane + half });
  }
  return { id: rapid.id, samples };
}

// Approximate distance covered if bracing begins now, using the simulation's
// current cruise/drag model. This is a timing cue, not a perfect-brace promise.
function braceDistance(state) {
  const speed = Math.max(0, finite(state.speed));
  const cruise = (state.mode === 'zen' ? 10.5 : 13 + clamp(finite(state.z) / 6500, 0, 1) * 8.5) +
    finite(state.rapid?.intensity) * (state.mode === 'zen' ? 1.1 : 4.4);
  const slow = cruise * .57, t = .62;
  return slow * t + (speed - slow) * (1 - Math.exp(-3.1 * t)) / 3.1;
}

export function scoutModel(state, objects = [], finishDistance = Infinity) {
  if (!state || state.ruleset === 'classic' || !Number.isFinite(state.z) || !Number.isFinite(state.x)) return null;
  const z = state.z, remaining = finishDistance - z;
  if (!(remaining > 0)) return null;
  const horizon = scoutRange(state), range = Math.min(horizon, remaining), finish = remaining <= horizon;
  const boat = clamp(laneAt(state.x, z), -1, 1), speed = Math.max(1, finite(state.speed, 13));
  const markers = objects.filter(o => TYPES.has(o.type) && !o.passed && !o.hit &&
    Number.isFinite(o.x) && Number.isFinite(o.z)).map(o => markerFor(o, z, boat, range)).filter(Boolean)
    .sort((a, b) => a.distance - b.distance);
  const rapids = (state.rapids || []).filter(r => !r.cleared && r.end > z && r.start < z + range)
    .sort((a, b) => a.start - b.start);
  const bands = rapids.map(rapid => rapidSamples(rapid, z, range));
  const gate = markers.find(m => m.type === 'gate'), rapid = rapids[0];
  const active = rapid && rapid.start <= z;
  const lookAt = rapid ? active ? Math.min(rapid.end, z + range, z + clamp(speed * .9, 8, 20)) : rapid.start : Infinity;
  let target = null;
  // Never tell the player to aim for a later rapid through an earlier gate.
  if (gate && (!rapid || z + gate.distance <= lookAt)) {
    target = { kind: 'Gate', lane: gate.lane, distance: gate.distance, tolerance: 1.15 / riverWidth(z + gate.distance) };
  } else if (rapid) {
    target = { kind: active ? 'Clean line' : 'Entry', lane: laneAt(rapidLineAt(rapid, lookAt), lookAt),
      distance: lookAt - z, tolerance: rapid.lineWidth * .3 / riverWidth(lookAt) };
  }
  const warningRange = Math.min(range, clamp(speed * 2.25, 18, 70));
  const threats = markers.filter(m => m.contact !== null && m.contact <= warningRange).sort((a, b) => a.contact - b.contact);
  // Prefer a solid obstacle over a nearly simultaneous brace opportunity.
  let threat = threats[0];
  if (threat?.type === 'wave') threat = threats.find(m => m.type !== 'wave' && m.contact <= threat.contact + speed * .35) || threat;
  let cue;
  if (threat) {
    const wave = threat.type === 'wave', timing = wave && threat.contact <= braceDistance(state);
    const title = wave ? state.bracing ? 'Brace held' : timing ? 'Brace now' : 'Wave ahead' :
      threat.type === 'sweeper' ? 'Timber swing' : NAMES[threat.type] + ' ahead';
    const detail = threat.contact <= .1 ? 'Alongside · ' : metres(threat.contact) + ' ahead · ';
    cue = { tone: wave ? 'wave' : 'hazard', title,
      detail: detail + (wave ? state.bracing ? 'hold steady' : timing ? 'hold brace' : 'prepare to brace' : 'in your lane'),
      key: threat.id + ':' + (timing ? 'timing' : 'ahead'), urgent: wave ? timing && !state.bracing : threat.contact / speed <= 1.25 };
  } else if (active && finite(state.stability, 100) < 35 && !state.bracing) {
    cue = { tone: 'hazard', title: 'Recover stability', detail: 'Brace and steady the kayak', key: 'stability', urgent: true };
  } else if (target) {
    const side = direction(target.lane - boat, target.tolerance);
    cue = { tone: 'target', title: target.kind === 'Clean line' ? (side === 'aligned' ? 'On the line' : 'Line ' + side) : target.kind + ' ' + side, direction: side,
      detail: metres(target.distance) + (target.kind === 'Entry' ? ' to rapid' : target.kind === 'Gate' ? ' to gate' : ' ahead') };
  } else {
    cue = { tone: 'neutral', title: finish ? 'Finish ahead' : 'Read the water',
      detail: finish ? metres(range) + ' to finish' : 'Watch the next bend' };
  }
  return { range, boat, markers, bands, target, threat, finish, cue };
}

// Fixed scale and physical footprint shapes. Fog/finish hide only the far
// section of the map; obstacles never jump because the chart rescaled.
const X = lane => +(62 + clamp(lane, -1, 1) * 50).toFixed(2);
const Y = distance => +(94 - clamp(distance / SCOUT_SCALE, 0, 1) * 84).toFixed(2);
const points = (samples, key) => samples.map(s => X(s[key]) + ' ' + Y(s.distance)).join(' L ');
export function scoutGlyphs(model) {
  if (!model) return [];
  const { range, boat, markers, bands, threat, finish } = model, glyphs = [];
  const add = (key, tag, cls, attrs) => glyphs.push({ key, tag, attrs: { class: cls, ...attrs } });
  add('water', 'rect', 'scout-water', { x:12, y:10, width:100, height:84, rx:2 });
  add('grid', 'path', 'scout-grid', { d:'M12 31H112 M12 52H112 M12 73H112 M62 10V94' });
  add('banks', 'path', 'scout-banks', { d:'M12 10V94 M112 10V94' });
  for (const {id, samples} of bands) {
    add(id + ':band', 'path', 'scout-band', { d:'M ' + points(samples, 'left') + ' L ' + points([...samples].reverse(), 'right') + ' Z' });
    add(id + ':line', 'path', 'scout-line-path', { d:'M ' + points(samples, 'lane') });
  }
  add('heading', 'path', 'scout-heading-line', { d:'M' + X(boat) + ' 94V' + Y(range) });
  for (const m of markers) {
    const x = X(m.lane), y = Y(m.distance), left = X(m.left), right = X(m.right);
    const key = 'object:' + m.id;
    if (m.type === 'gate') {
      add(key, 'path', 'scout-gate', { d:'M' + left + ' ' + y + 'H' + right });
      add(key + ':l', 'circle', 'scout-gate-post', { cx:left, cy:y, r:2.2 });
      add(key + ':r', 'circle', 'scout-gate-post', { cx:right, cy:y, r:2.2 });
    } else if (m.type === 'energy') {
      add(key, 'rect', 'scout-energy', { x:-2.4, y:-2.4, width:4.8, height:4.8, transform:'translate(' + x + ' ' + y + ') rotate(45)' });
    } else {
      const kind = m.type === 'wave' ? 'wave' : m.type === 'sweeper' ? 'sweeper' : 'hazard';
      const danger = m === threat ? ' scout-threat' : '';
      const top = Y(Math.min(range, m.back)), bottom = Y(Math.max(0, m.front));
      if (m.type === 'wave') {
        // A crest has its own silhouette, not merely a blue hazard bar.
        const mid = (top + bottom) / 2, w = Math.max(1, right-left);
        const a = left + w / 4, b = left + w / 2;
        add(key, 'path', 'scout-object scout-wave' + danger, { d:'M' + left + ' ' + mid + ' Q' + a + ' ' + (mid-2) + ' ' + b + ' ' + mid + ' T' + right + ' ' + mid });
      } else {
        add(key, 'rect', 'scout-object scout-' + kind + danger, { x:left, y:top, width:Math.max(1, right-left), height:Math.max(1.8, bottom-top), rx:1.5 });
      }
      if (m.type === 'whirlpool') add(key + ':core', 'circle', 'scout-whirlpool', { cx:x, cy:y, r:2.7 });
      if (m.type === 'sweeper') add(key + ':timber', 'circle', 'scout-timber', { cx:x, cy:y, r:2 });
    }
  }
  add('veil', 'rect', 'scout-veil', { x:12, y:10, width:100, height:Math.max(0,Y(range)-10) });
  add('horizon', 'path', finish ? 'scout-finish' : 'scout-horizon', { d:'M12 ' + Y(range) + 'H112' });
  add('boat', 'path', 'scout-boat', { d:'M0 -5L4 4L0 2L-4 4Z', transform:'translate(' + X(boat) + ' 94)' });
  return glyphs;
}

/** Keyed SVG reconciliation. No innerHTML parsing or node recreation at 16 Hz. */
export class ScoutChart {
  constructor(root) { this.root = root; this.nodes = new Map(); }
  update(model) {
    const glyphs = scoutGlyphs(model), keys = new Set(glyphs.map(g => g.key));
    for (const [key, node] of this.nodes) if (!keys.has(key)) { node.remove(); this.nodes.delete(key); }
    glyphs.forEach((glyph, index) => {
      let node = this.nodes.get(glyph.key);
      if (!node) {
        node = this.root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', glyph.tag);
        this.nodes.set(glyph.key, node);
      }
      for (const [attr, value] of Object.entries(glyph.attrs)) {
        if (node.getAttribute(attr) !== String(value)) node.setAttribute(attr, String(value));
      }
      if (this.root.children[index] !== node) this.root.insertBefore(node, this.root.children[index] || null);
    });
  }
}

export function scoutMarkup() {
  return '<div class="river-scout" data-river="scout" hidden aria-label="Downstream scout">' +
    '<svg class="scout-map" viewBox="4 5 116 97" aria-hidden="true"><g data-river="scout-drawing"></g></svg>' +
    '<div class="scout-copy"><div class="scout-heading"><span>River Scout</span><strong data-river="scout-range"></strong></div>' +
    '<strong class="scout-title" data-river="scout-title"></strong><span class="scout-detail" data-river="scout-detail"></span>' +
    '<div class="scout-legend" aria-hidden="true"><span><i class="legend-line"></i>Line</span><span><i class="legend-hazard"></i>Hazard</span><span><i class="legend-wave"></i>Wave</span></div></div></div>' +
    '<div class="river-announcement" data-river="scout-announcement" role="status" aria-live="polite" aria-atomic="true"></div>';
}
