import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { Simulation } from '../src/game/simulation.js';
import { GhostRecorder } from '../src/game/ghost.js';
import { formatRouteCode, parseRouteCode, routeRuleset, readRouteLink, routeLink, previewRoute } from '../src/game/routes.js';
import { CLASSIC_STORAGE_KEYS, STORAGE_KEYS, loadRecords, recordRun, loadRouteRecords, recordRouteRun, loadGhost, recordGhost } from '../src/game/persistence.js';
import { TRIALS, evaluateTrial, medalFor, trialProgress } from '../src/game/trials.js';

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test('ER1 links retain classic rules; ER2 is the new default and sharing preserves the chosen ruleset', () => {
  assert.equal(formatRouteCode(42), 'ER2-0000002A');
  assert.equal(formatRouteCode(42, 'classic'), 'ER1-0000002A');
  for (const [code, ruleset] of [[' er1-0000002a ', 'classic'], ['ER2-0000002A', 'whitewater']]) {
    assert.equal(parseRouteCode(code), 42);
    assert.equal(routeRuleset(code), ruleset);
    const link = routeLink('https://example.org/Endless-Rapids/?debug=true#camp', 42, ruleset);
    assert.deepEqual(readRouteLink(link), { status: 'valid', seed: 42, ruleset });
    assert.equal(new URL(link).searchParams.size, 1);
  }
  assert.equal(parseRouteCode('ER3-0000002A'), null);
  assert.deepEqual(readRouteLink('https://example.org/?route=ER1-0000002A&route=ER2-0000002A'), { status: 'invalid' });
  assert.notDeepEqual(previewRoute(42, 'classic'), previewRoute(42, 'whitewater'));
});

test('classic generation matches immutable pre-expansion course fingerprints', () => {
  const fixtures = [
    [0, '925ff270fb5fe50761a1e6b870b834544094578055d09f17de2e238972830760'],
    [42, '4b64de607ec3f2e594349a96a39fe48ea6da5975d46cc0b4cdfd28c533141278'],
    [21765, 'cee3447add972506c051e4cb0e6c22028d6c6d387500f901bd74d201bb80b9ac'],
    [491, '3aea799a2216038053214fecf97e7544f6e219a6d2a1835b2462d0b0b9872860'],
    [0xffffffff, '7794c068bb9643a9efa00753a6f4617dc4275f9f39b36fc969c85a7d6c40137a'],
  ];
  for (const [seed, expected] of fixtures) {
    const simulation = new Simulation({ seed, ruleset: 'classic' });
    assert.equal(createHash('sha256').update(JSON.stringify(simulation.objects)).digest('hex'), expected);
  }
});

test('classic steering, surge, brace, collisions and scoring retain their original outcomes', () => {
  const simulation = new Simulation({ seed: 0, ruleset: 'classic' });
  for (let i = 0; i < 480; i++) simulation.step(1 / 60, {
    steer: Math.sin(i / 65) * .3, boost: i % 90 < 25, brake: i % 90 > 75,
  });
  const expected = { x: 20.603276169289863, z: 114.13422532608776, speed: 16.345231043540654,
    health: 74, stamina: 97.16666666666654, score: 285, gates: 1, hits: 1, elapsed: 8.000000000000187 };
  for (const [key, value] of Object.entries(expected)) assert.equal(simulation.state[key], value, key);
  simulation.reset();
  assert.equal(simulation.state.ruleset, 'classic');
});

test('classic and wildwater competitive records remain separate without overwriting either', () => {
  const store = storage();
  const run = { mode: 'expedition', seed: 42, distance: 300, score: 900, gates: 2 };
  recordRun({ ...run, ruleset: 'classic' }, store);
  recordRouteRun({ ...run, ruleset: 'classic' }, store);
  assert.equal(loadRecords(store).runs, 0);
  assert.deepEqual(loadRouteRecords(store), []);
  recordRun({ ...run, distance: 600, ruleset: 'whitewater' }, store);
  recordRouteRun({ ...run, distance: 600, ruleset: 'whitewater' }, store);
  assert.equal(loadRecords(store).bestDistance, 600);
  assert.equal(loadRecords(store, 'classic').bestDistance, 300);
  assert.equal(loadRouteRecords(store)[0].bestDistance, 600);
  assert.equal(loadRouteRecords(store, 'classic')[0].bestDistance, 300);
  assert.notEqual(STORAGE_KEYS.records, CLASSIC_STORAGE_KEYS.records);
  assert.ok(store.getItem(CLASSIC_STORAGE_KEYS.routeRecords));
});

test('a classic personal ghost cannot leak into a wildwater run with the same seed', () => {
  const store = storage(), simulation = new Simulation({ seed: 42, ruleset: 'classic' });
  const recorder = new GhostRecorder(42, simulation.state);
  for (let i = 0; i < 180; i++) { simulation.step(1 / 60); recorder.observe(simulation.state); }
  const trace = recorder.finish(simulation.state);
  assert.ok(trace);
  assert.equal(recordGhost(trace, store, 'classic'), true);
  assert.equal(loadGhost(42, store), null);
  assert.deepEqual(loadGhost(42, store, 'classic'), trace);
  assert.equal(recordGhost(trace, store), true);
  assert.deepEqual(loadGhost(42, store, 'classic'), trace);
});

test('new wildwater trials have distinct IDs, actual rapid metrics and their own medal targets', () => {
  assert.equal(TRIALS.length, 6);
  assert.ok(TRIALS.slice(0, 3).every(trial => trial.ruleset === 'classic'));
  for (const trial of TRIALS.slice(3)) {
    assert.equal(trial.ruleset, 'whitewater');
    assert.ok(trial.id.endsWith('-er2'));
    const state = { seed: trial.seed, ruleset: trial.ruleset, mode: 'expedition', distance: trial.distance,
      health: 100, elapsed: 200, cleanRapids: 16, over: false };
    assert.equal(evaluateTrial(trial, { ...state, ruleset: 'classic' }), null);
    assert.equal(evaluateTrial(trial, { ...state, distance: trial.distance - 1 }), null);
    assert.equal(evaluateTrial(trial, { ...state, health: 0, over: true }).medal, 0);
    const metric = trial.thresholds[2];
    assert.equal(medalFor(trial, metric), 3);
    assert.equal(medalFor(trial, trial.thresholds[1]), 2);
    assert.ok(trialProgress(trial, state).goal.includes(String(metric)), trial.name);
  }
});
