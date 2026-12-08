import assert from 'node:assert/strict';
import test from 'node:test';
import { Simulation } from '../src/game/simulation.js';
import { riverCenter, riverWidth } from '../src/game/river.js';
import { rapidLineAt } from '../src/game/whitewater.js';
import { scoutModel, scoutRange, scoutDrawing } from '../src/ui/river-scout.js';

const stateAt = (z = 0, lane = 0) => ({ z, x: riverCenter(z) - lane * riverWidth(z),
  speed: 13, weather: { fog: 0 }, ruleset: 'whitewater', rapids: [] });
const objectAt = (type, z, lane, extras = {}) => ({
  id: type + z, type, z, x: riverCenter(z) - lane * riverWidth(z), radius: 1, ...extras,
});

test('the scout respects chase-camera directions and shows the actual gate span', () => {
  const state = stateAt(80);
  const left = scoutModel(state, [objectAt('gate', 100, -.4, { width: 6.2 })]);
  assert.equal(left.cue.title, 'Gate left');
  assert.equal(left.markers[0].distance, 20);
  assert.ok(Math.abs(left.markers[0].lane + .4) < 1e-10);
  assert.ok(Math.abs(left.markers[0].right - left.markers[0].left - 6.2 / riverWidth(100)) < 1e-10);
  assert.equal(scoutModel(state, [objectAt('gate', 100, .4, { width: 6.2 })]).cue.title, 'Gate right');
  assert.equal(scoutModel(state, [objectAt('gate', 100, 0, { width: 6.2 })]).cue.title, 'Gate aligned');
  assert.match(scoutDrawing(left), /scout-gate-post/);
});

test('scout visibility scales with speed and fog, clips at a trial finish and ignores passed objects', () => {
  const state = stateAt();
  assert.ok(scoutRange({ ...state, speed: 40 }) > scoutRange(state));
  assert.ok(scoutRange({ ...state, weather: { fog: .9 } }) < scoutRange(state));
  const model = scoutModel(state, [objectAt('rock', -5, 0), objectAt('rock', 5, 0, { passed: true }),
    objectAt('rock', 10, 0, { hit: true }), objectAt('energy', 20, 0), objectAt('rock', 35, 0)], 30);
  assert.equal(model.range, 30);
  assert.equal(model.finish, true);
  assert.deepEqual(model.markers.map(m => m.type), ['energy']);
  assert.match(scoutDrawing(model), /scout-finish/);
  assert.equal(scoutModel(state, [], 0), null);
  assert.equal(scoutModel({ ...state, ruleset: 'classic' }), null);
});

test('warnings use the current lane and full moving-timber envelope, not just its current centre', () => {
  const state = stateAt();
  const sweeper = objectAt('sweeper', 16, .34, { baseX: riverCenter(16) - .19 * riverWidth(16),
    radius: .34, length: 3.8, amplitude: .85 });
  const model = scoutModel(state, [sweeper, objectAt('rock', 8, .8)]);
  assert.equal(model.threat.id, sweeper.id);
  assert.equal(model.cue.title, 'Moving timber ahead');
  assert.match(scoutDrawing(model), /scout-threat/);
  assert.equal(scoutModel(state, [objectAt('rock', 45, 0)]).threat, undefined);
  const wave = objectAt('wave', 12, 0, { length: 3.6, radius: .62 });
  assert.equal(scoutModel(state, [wave]).cue.title, 'Brace for wave');
  assert.equal(scoutModel({ ...state, bracing: true }, [wave]).cue.title, 'Wave in your lane');
});

test('actual seeded rapid geometry is drawn before entry and sampled ahead inside the rapid', () => {
  const sim = new Simulation({ seed: 42 });
  const rapid = sim.rapids[0];
  const approach = { ...sim.state, ...stateAt(rapid.start - 25), rapids: sim.rapids };
  const entry = scoutModel(approach);
  assert.equal(entry.target.kind, 'Entry');
  assert.equal(entry.target.distance, 25);
  const sample = entry.bands[0][0], at = rapid.start;
  assert.ok(Math.abs(sample.lane - (riverCenter(at) - rapidLineAt(rapid, at)) / riverWidth(at)) < 1e-10);
  const active = scoutModel({ ...approach, ...stateAt(rapid.start + 10), rapids: sim.rapids });
  assert.equal(active.target.kind, 'Clean line');
  assert.ok(active.target.distance > 0);
  assert.ok(active.bands[0].length > 2);
  assert.match(scoutDrawing(active), /scout-band/);
});

test('live chart follows deterministic courses without changing physics, events, or objects', () => {
  for (const seed of [0, 42, 491, 0xffffffff]) {
    const a = new Simulation({ seed, mode: 'zen' }), b = new Simulation({ seed, mode: 'zen' });
    for (let i = 0; i < 720; i++) {
      const input = { steer: Math.sin(i / 80) * .3, boost: i % 100 < 30, brake: i % 100 > 80 };
      a.step(1 / 30, input); b.step(1 / 30, input);
      if (i % 4 === 0) {
        const model = scoutModel(a.state, a.objects);
        assert.ok(model.markers.every(m => m.distance > 0 && m.distance <= model.range));
        assert.doesNotMatch(scoutDrawing(model), /NaN|Infinity|undefined/);
      }
    }
    assert.deepEqual(a.state, b.state);
    assert.deepEqual(a.objects, b.objects);
    assert.deepEqual(a.consumeEvents(), b.consumeEvents());
  }
});
