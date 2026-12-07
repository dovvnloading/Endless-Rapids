import assert from 'node:assert/strict';
import test from 'node:test';
import { GhostRecorder, sampleGhost, ghostRace, ghostSummary, normalizeGhostTrace, GHOST_LIMIT_MS, MAX_GHOST_SAMPLES, MAX_GHOSTS, MAX_GHOST_STORAGE_CHARS } from '../src/game/ghost.js';
import { riverCenter } from '../src/game/river.js';
import { Simulation } from '../src/game/simulation.js';
import { loadGhost, loadGhostSummaries, recordGhost, STORAGE_KEYS } from '../src/game/persistence.js';

const state = (seed, elapsed, speed = 13, mode = 'expedition') => {
  const z = elapsed * speed;
  return { seed, mode, elapsed, x: riverCenter(z), z, distance: z, speed, steer: 0, boosting: false };
};
function trace(seed = 0, duration = 3, speed = 13) {
  const recorder = new GhostRecorder(seed, state(seed, 0, speed));
  for (let i = 1; i < duration * 20; i++) recorder.observe(state(seed, i / 20, speed));
  return recorder.finish(state(seed, duration, speed));
}
const store = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
};

test('fixed-rate ghost recording interpolates actual poses and includes the terminal sample', () => {
  const seed = 0, recorder = new GhostRecorder(seed, state(seed, 0));
  for (const t of [.13, .26, .49, .98, 1.43, 1.92]) recorder.observe(state(seed, t));
  const saved = recorder.finish(state(seed, 2.13));
  assert.equal(saved.seed, 0);
  assert.equal(saved.finishTime, 2130);
  assert.equal(saved.finishDistance, 2769);
  assert.deepEqual(saved.samples.map(s => s[0]), [0,200,400,600,800,1000,1200,1400,1600,1800,2000,2130]);
  assert.equal(saved.samples[1][1], 260);
  assert.ok(Math.abs(sampleGhost(saved, .35).z - 4.55) < .011);
  assert.ok(Math.abs(sampleGhost(saved, 2.13).z - 27.69) < .011);
  assert.equal(sampleGhost(saved, 2.131), null);
  assert.equal(sampleGhost(saved, -1), null);
  assert.equal(sampleGhost(saved, NaN), null);
});

test('ghost recording ignores duplicate pause frames and free paddle or mismatched routes', () => {
  const recorder = new GhostRecorder(7, state(7, 0));
  recorder.observe(state(7, .2));
  for (let i = 0; i < 120; i++) recorder.observe(state(7, .2));
  assert.equal(recorder.samples.length, 2);
  recorder.observe(state(8, 1));
  recorder.observe(state(7, 1, 13, 'zen'));
  assert.equal(recorder.samples.length, 2);
  assert.equal(recorder.finish(state(7, 1)), null);
  assert.equal(recorder.finish(state(7, 3, 13, 'zen')), null);
  assert.equal(recorder.finish(state(8, 3)), null);
  const saved = recorder.finish(state(7, 3));
  assert.equal(saved.samples.length, 16);
  const player = state(7, 1, 15);
  const race = ghostRace(saved, player);
  assert.equal(race.delta, 2);
  assert.deepEqual(ghostRace(saved, player), race);
  assert.equal(ghostRace(saved, state(8, 1)), null);
  assert.equal(ghostRace(saved, state(7, 1, 13, 'zen')), null);
  assert.equal(ghostRace(saved, state(7, 3.1)).ended, true);
  assert.equal(ghostRace(saved, state(7, 3.1)).truncated, false);
});

test('five-minute recording cap distinguishes a clipped trace', () => {
  const saved = trace(0xffffffff, 360, 21);
  assert.equal(saved.samples.length, MAX_GHOST_SAMPLES);
  assert.equal(saved.samples.at(-1)[0], GHOST_LIMIT_MS);
  assert.equal(saved.finishTime, 360000);
  assert.deepEqual(ghostSummary(saved), { seed: 0xffffffff, distance: 7560, recordedDistance: 6300, recordedSeconds: 300, truncated: true });
  assert.equal(sampleGhost(saved, 300.01), null);
  assert.equal(ghostRace(saved, state(0xffffffff, 301, 21)).truncated, true);
});

test('real simulation path records steering, boost and position without changing game state', () => {
  const sim = new Simulation({ seed: 42 });
  const control = new Simulation({ seed: 42 });
  const recorder = new GhostRecorder(42, sim.state);
  for (let i = 0; i < 180; i++) {
    const input = { steer: i < 60 ? .4 : -.25, boost: i < 100 };
    sim.step(1/60, input);
    control.step(1/60, input);
    recorder.observe(sim.state);
  }
  const saved = recorder.finish(sim.state);
  assert.ok(saved);
  assert.deepEqual(sim.state, control.state);
  assert.deepEqual(sim.objects, control.objects);
  assert.ok(saved.samples.some(s => s[3] > 0 && s[5] === 1));
  const replay = sampleGhost(saved, sim.state.elapsed);
  assert.ok(replay);
  assert.ok(Math.abs(replay.z - sim.state.z) < .01);
  assert.ok(Math.abs(replay.x - sim.state.x) < .01);
});

test('invalid, oversized or off-course traces are rejected rather than repaired', () => {
  const valid = trace();
  const malformed = [
    {...valid, seed: -1}, {...valid, finishDistance: 1}, {...valid, finishTime: 1},
    {...valid, samples: [valid.samples[0]]},
    {...valid, samples: Array(MAX_GHOST_SAMPLES + 1).fill(valid.samples[0])},
    {...valid, samples: valid.samples.map((s,i) => i === 1 ? [s[0],s[1],99999,s[3],s[4],s[5]] : s)},
    {...valid, samples: valid.samples.map((s,i) => i === 1 ? [0,...s.slice(1)] : s)},
    {...valid, samples: valid.samples.map((s,i) => i === 1 ? [s[0],999999,...s.slice(2)] : s)},
    {...valid, samples: valid.samples.map((s,i) => i === 1 ? [...s.slice(0,5),2] : s)},
  ];
  for (const value of malformed) assert.equal(normalizeGhostTrace(value), null);
  assert.deepEqual(normalizeGhostTrace(valid), valid);
  const cloned = normalizeGhostTrace(valid);
  cloned.samples[1][1] = 0;
  assert.notEqual(valid.samples[1][1], 0);
});

test('local ghosts improve strictly by full distance and remain isolated by route', () => {
  const storage = store();
  assert.equal(loadGhost(0, storage), null);
  assert.equal(recordGhost(trace(0), storage), true);
  assert.equal(recordGhost(trace(0, 2), storage), false);
  assert.equal(recordGhost(trace(0), storage), false);
  assert.equal(recordGhost(trace(1, 4), storage), true);
  assert.equal(recordGhost(trace(0, 5), storage), true);
  assert.deepEqual(loadGhostSummaries(storage).map(s => s.seed), [0, 1]);
  assert.equal(loadGhost(0, storage).finishDistance, 6500);
  assert.equal(loadGhost(2, storage), null);
});

test('ghost storage caps recent recordings, rejects oversized data and tolerates denied writes', () => {
  const storage = store();
  for (let seed = 0; seed < MAX_GHOSTS + 1; seed++) assert.equal(recordGhost(trace(seed, 310, 21), storage), true);
  assert.equal(loadGhost(0, storage), null);
  assert.equal(loadGhostSummaries(storage).length, MAX_GHOSTS);
  assert.ok(storage.getItem(STORAGE_KEYS.ghosts).length < MAX_GHOST_STORAGE_CHARS);
  const existing = loadGhost(1, storage);
  storage.setItem = () => { throw Error('Quota exceeded'); };
  assert.equal(recordGhost(trace(1, 320, 21), storage), true);
  assert.ok(loadGhost(1, storage).finishDistance > existing.finishDistance);
  const detached = loadGhost(1, storage);
  detached.samples[0][2] = 0;
  assert.notEqual(loadGhost(1, storage).samples[0][2], 0);
  const oversized = store();
  oversized.setItem(STORAGE_KEYS.ghosts, 'x'.repeat(MAX_GHOST_STORAGE_CHARS + 1));
  assert.deepEqual(loadGhostSummaries(oversized), []);
});
