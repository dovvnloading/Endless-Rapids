import assert from 'node:assert/strict';
import test from 'node:test';
import { Simulation } from '../src/game/simulation.js';
import { riverCenter, riverWidth } from '../src/game/river.js';
import { rapidLineAt } from '../src/game/whitewater.js';
import { SCOUT_SCALE, scoutModel, scoutRange, scoutGlyphs, ScoutChart } from '../src/ui/river-scout.js';

const stateAt = (z = 0, lane = 0, extras = {}) => ({ z, x: riverCenter(z) - lane * riverWidth(z),
  speed: 13, weather: { fog: 0 }, ruleset: 'whitewater', rapids: [], ...extras });
const objectAt = (type, z, lane, extras = {}) => ({
  id: type + z, type, z, x: riverCenter(z) - lane * riverWidth(z), radius: 1, ...extras,
});
const glyph = (m, key) => scoutGlyphs(m).find(g => g.key === key);

test('the scout respects chase-camera directions and shows the actual gate span', () => {
  const s = stateAt(80);
  const left = scoutModel(s, [objectAt('gate', 100, -.4, { width: 6.2 })]);
  assert.equal(left.cue.title, 'Gate left');
  assert.equal(left.markers[0].distance, 20);
  assert.ok(Math.abs(left.markers[0].lane + .4) < 1e-10);
  assert.ok(Math.abs(left.markers[0].right - left.markers[0].left - 6.2 / riverWidth(100)) < 1e-10);
  assert.equal(scoutModel(s, [objectAt('gate', 100, .4, { width: 6.2 })]).cue.title, 'Gate right');
  assert.equal(scoutModel(s, [objectAt('gate', 100, 0, { width: 6.2 })]).cue.title, 'Gate aligned');
  assert.equal(glyph(left, 'object:gate100:l').tag, 'circle');
});

test('first gate is visible at launch; fog changes sight horizon but never chart scale', () => {
  const s = stateAt();
  assert.ok(scoutRange(s) >= 110);
  assert.ok(scoutRange({ ...s, speed: 40 }) > scoutRange(s));
  assert.ok(scoutRange({ ...s, weather: { fog: .9 } }) < scoutRange(s));
  assert.ok(scoutRange({ ...s, speed: 100 }) <= SCOUT_SCALE);
  const objects = [objectAt('gate', 35, 0, { width: 6.2 })];
  const clear = scoutModel(s, objects), fog = scoutModel({ ...s, weather: { visibility: .5 } }, objects);
  assert.deepEqual(glyph(clear, 'object:gate35'), glyph(fog, 'object:gate35'));
  assert.ok(glyph(fog, 'veil').attrs.height > glyph(clear, 'veil').attrs.height);
});

test('trial finish clips the chart at its true position, and passed objects disappear', () => {
  const s = stateAt();
  const model = scoutModel(s, [objectAt('rock', -5, 0), objectAt('rock', 5, 0, { passed: true }),
    objectAt('rock', 10, 0, { hit: true }), objectAt('energy', 20, 0), objectAt('rock', 35, 0)], 30);
  assert.equal(model.range, 30);
  assert.equal(model.finish, true);
  assert.deepEqual(model.markers.map(m => m.type), ['energy']);
  assert.equal(glyph(model, 'horizon').attrs.class, 'scout-finish');
  assert.equal(glyph(model, 'horizon').attrs.d, 'M12 73H112');
  assert.equal(scoutModel(s, [], 0), null);
  assert.equal(scoutModel({ ...s, ruleset: 'classic' }), null);
});

test('current-lane warnings use conservative moving-timber swing and physical contact distance', () => {
  const s = stateAt();
  const sweeper = objectAt('sweeper', 16, .34, { baseX: riverCenter(16) - .19 * riverWidth(16),
    radius: .34, length: 3.8, amplitude: .85 });
  const model = scoutModel(s, [sweeper, objectAt('rock', 8, .8)]);
  assert.equal(model.threat.id, sweeper.id);
  assert.equal(model.cue.title, 'Timber swing');
  assert.match(glyph(model, 'object:' + sweeper.id).attrs.class, /scout-threat/);
  assert.ok(model.threat.contact < model.threat.distance);
  assert.equal(scoutModel(s, [objectAt('rock', 45, 0)]).threat, undefined);
});

test('actual seeded rapid geometry is drawn before entry and sampled ahead inside the rapid', () => {
  const sim = new Simulation({ seed: 42 });
  const rapid = sim.rapids[0];
  const approach = { ...sim.state, ...stateAt(rapid.start - 25), rapids: sim.rapids };
  const entry = scoutModel(approach);
  assert.equal(entry.target.kind, 'Entry');
  assert.equal(entry.target.distance, 25);
  const sample = entry.bands[0].samples[0], at = rapid.start;
  assert.ok(Math.abs(sample.lane - (riverCenter(at) - rapidLineAt(rapid, at)) / riverWidth(at)) < 1e-10);
  const active = scoutModel({ ...approach, ...stateAt(rapid.start + 10), rapids: sim.rapids });
  assert.equal(active.target.kind, 'Clean line');
  assert.ok(active.target.distance > 0);
  assert.ok(active.bands[0].samples.length > 2);
  assert.equal(glyph(active, rapid.id + ':band').attrs.class, 'scout-band');
});

test('earlier gate wins over a later rapid even beyond the old 24 m cut-off', () => {
  const sim = new Simulation({ seed: 42 }), rapid = sim.rapids[0];
  const s = stateAt(rapid.start - 70, 0, { rapids: sim.rapids });
  const gate = objectAt('gate', s.z + 50, .2, { width: 6.2 });
  assert.equal(scoutModel(s, [gate]).target.kind, 'Gate');
});

test('wave prompts distinguish scouting, approximate brace timing and holding a brace', () => {
  const s = stateAt();
  const wave = objectAt('wave', 12, 0, { length: 3.6, radius: .62 });
  assert.equal(scoutModel(s, [wave]).cue.title, 'Wave ahead');
  const near = objectAt('wave', 6, 0, { length: 3.6, radius: .62 });
  assert.equal(scoutModel(s, [near]).cue.title, 'Brace now');
  assert.equal(scoutModel({ ...s, bracing: true }, [near]).cue.title, 'Brace held');
  assert.equal(scoutModel(s, [near, objectAt('rock', 7, 0)]).cue.title, 'Rock ahead');
});

test('capsule contact accounts for rotation, lateral clearance and hazards alongside the boat', () => {
  const s = stateAt(10);
  const vertical = objectAt('log', 12, 0, { length: 4, radius: .34, rotation: Math.PI / 2 });
  assert.equal(scoutModel(s, [vertical]).threat.contact, 0);
  const offset = objectAt('log', 12, .15, { length: 4, radius: .34, rotation: Math.PI / 2 });
  assert.equal(scoutModel(s, [offset]).threat, undefined);
  const alongside = objectAt('log', 9, 0, { length: 4, radius: .34, rotation: Math.PI / 2 });
  assert.equal(scoutModel(s, [alongside]).threat.id, alongside.id);
  assert.match(scoutModel(s, [alongside]).cue.detail, /Alongside/);
});

test('stability guidance does not override nearby physical hazards', () => {
  const sim = new Simulation({ seed: 42 }), rapid = sim.rapids[0];
  const s = stateAt(rapid.start + 4, 0, { rapids: sim.rapids, stability: 20 });
  assert.equal(scoutModel(s).cue.title, 'Recover stability');
  assert.notEqual(scoutModel({ ...s, bracing: true }).cue.title, 'Recover stability');
  assert.equal(scoutModel(s, [objectAt('rock', s.z + 5, 0)]).cue.title, 'Rock ahead');
});

test('keyed chart reuses SVG nodes and skips identical attribute writes', () => {
  const root = { children: [], writes: 0, created: 0, insertBefore(node, before) {
    if (this.children.includes(node)) this.children.splice(this.children.indexOf(node), 1);
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
  }};
  root.ownerDocument = { createElementNS(ns, tag) {
    root.created++; const attrs = new Map();
    return { tag, getAttribute: key => attrs.get(key), setAttribute(key, value) { attrs.set(key, value); root.writes++; },
      remove() { root.children.splice(root.children.indexOf(this), 1); } };
  }};
  const chart = new ScoutChart(root), s = stateAt();
  const rock = objectAt('rock', 18, 0);
  const model = scoutModel(s, [rock]);
  chart.update(model);
  const node = chart.nodes.get('object:' + rock.id), created = root.created, writes = root.writes;
  chart.update(model);
  assert.equal(root.created, created);
  assert.equal(root.writes, writes);
  chart.update(scoutModel(stateAt(1), [rock]));
  assert.equal(chart.nodes.get('object:' + rock.id), node);
  chart.update(scoutModel(s));
  assert.equal(chart.nodes.has('object:' + rock.id), false);
  assert.equal(root.children.includes(node), false);
  chart.update(null);
  assert.equal(root.children.length, 0);
});

test('live chart follows deterministic courses without changing physics, events, or objects', () => {
  for (const seed of [0, 42, 491, 0xffffffff]) {
    const a = new Simulation({ seed, mode: 'zen' }), b = new Simulation({ seed, mode: 'zen' });
    for (let i = 0; i < 720; i++) {
      const input = { steer: Math.sin(i / 80) * .3, boost: i % 100 < 30, brake: i % 100 > 80 };
      a.step(1 / 30, input); b.step(1 / 30, input);
      if (i % 4 === 0) {
        const model = scoutModel(a.state, a.objects);
        assert.ok(model.markers.every(m => m.back > 0 && m.front <= model.range));
        assert.doesNotMatch(JSON.stringify(scoutGlyphs(model)), /NaN|Infinity|undefined/);
      }
    }
    assert.deepEqual(a.state, b.state);
    assert.deepEqual(a.objects, b.objects);
    assert.deepEqual(a.consumeEvents(), b.consumeEvents());
  }
});


test('brace-now cue produces a perfect brace at the live 16 Hz HUD cadence in controlled wave encounters', () => {
  for (const initialSpeed of [8, 13, 22, 36, 44]) {
    for (const boost of [false, true]) {
      const sim = new Simulation({ seed: 42 });
      // Isolate one real collision capsule, leaving speed, steering, weather,
      // brace duration, hit handling and scoring to the actual simulation.
      sim.rapids = [];
      sim.state.rapids = sim.rapids;
      sim.state.speed = initialSpeed;
      sim.objects = [objectAt('wave', 40, 0, { radius: .62, length: 4.8, rotation: 0 })];
      let bracing = false, impact = null;
      for (let i = 0; i < 180; i++) {
        if (scoutModel(sim.state, sim.objects).cue.title === 'Brace now') bracing = true;
        sim.step(1 / 16, { boost: boost && !bracing, brake: bracing });
        impact = sim.consumeEvents().find(e => ['perfect-brace', 'brace', 'hit'].includes(e.type));
        if (impact) break;
      }
      assert.ok(bracing, 'the cue must arrive before the crest');
      assert.equal(impact?.type, 'perfect-brace', 'initial speed ' + initialSpeed + ', surge ' + boost);
      assert.equal(sim.state.perfectBraces, 1);
      assert.equal(sim.state.hits, 0);
    }
  }
});

test('wave glyphs have a crest shape, not a color-only distinction from rocks', () => {
  const s = stateAt(), rock = objectAt('rock',15,.4), wave = objectAt('wave',20,0,{ radius:.62,length:4 });
  const model = scoutModel(s,[rock,wave]);
  assert.equal(glyph(model,'object:'+rock.id).tag,'rect');
  assert.equal(glyph(model,'object:'+wave.id).tag,'path');
  assert.match(glyph(model,'object:'+wave.id).attrs.d,/Q/);
});
