import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME, Simulation } from '../src/game/simulation.js';
import { RiverAudio } from '../src/game/audio.js';
import { riverCenter, riverWidth } from '../src/game/river.js';

const runFor = (simulation, seconds, input = {}, dt = 1 / 60) => {
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) simulation.step(dt, input);
};

test('a seed reproduces a course while another seed changes it', () => {
  const first = new Simulation({ seed: 491 });
  const same = new Simulation({ seed: 491 });
  const other = new Simulation({ seed: 492 });
  assert.deepEqual(first.objects, same.objects);
  assert.notDeepEqual(first.objects, other.objects);
  assert.equal(first.state.x, riverCenter(0));
  assert.equal(first.state.health, 100);
  assert.equal(first.state.score, 0);
});

test('every generated hazard respects the river bank and a generous safe line', () => {
  const simulation = new Simulation({ seed: 911, mode: 'zen' });
  const seen = new Set();
  for (let stretch = 0; stretch < 80; stretch++) {
    simulation.state.z = stretch * 100;
    simulation.state.distance = simulation.state.z;
    simulation.state.x = riverCenter(simulation.state.z);
    simulation.step(1 / 60);
    for (const object of simulation.objects) {
      if (seen.has(object.id)) continue;
      seen.add(object.id);
      assert.ok(Number.isFinite(object.x) && Number.isFinite(object.z));
      const halfWidth = riverWidth(object.z);
      if (object.type === 'gate') {
        assert.ok(Math.abs(object.x - riverCenter(object.z)) + object.width / 2 < halfWidth);
      } else if (object.type === 'rock' || object.type === 'log') {
        const extent = object.type === 'log' ? object.length / 2 + object.radius : object.radius;
        assert.ok(Math.abs(object.x - riverCenter(object.z)) + extent < halfWidth);
        assert.ok(Math.abs(object.x - object.safeX) >= extent + 2.35 - 1e-8);
      }
    }
    assert.ok(simulation.objects.length < 100, 'streamed course must stay bounded');
    assert.ok(simulation.objects.every((o) => o.z >= simulation.state.z - GAME.keepBehind));
    assert.ok(simulation.objects.every((o) => o.z <= simulation.state.z + GAME.visibleAhead));
  }
  assert.ok(seen.size > 300, 'check many distinct sections, not only the starting stretch');
});

test('small render-step differences produce the same movement', () => {
  const at60 = new Simulation({ seed: 72, mode: 'zen' });
  const at120 = new Simulation({ seed: 72, mode: 'zen' });
  runFor(at60, 10, { steer: 0.13 }, 1 / 60);
  runFor(at120, 10, { steer: 0.13 }, 1 / 120);
  assert.ok(Math.abs(at60.state.z - at120.state.z) < 1e-7);
  assert.ok(Math.abs(at60.state.x - at120.state.x) < 1e-7);
  assert.equal(at60.state.score, at120.state.score);
});

test('sprint consumes stamina, then recovers; braking reduces speed', () => {
  const simulation = new Simulation({ mode: 'zen' });
  runFor(simulation, 3, { boost: true });
  assert.ok(simulation.state.boosting);
  assert.ok(simulation.state.stamina < 30 && simulation.state.stamina > 25);
  assert.ok(simulation.state.speed > 16);
  runFor(simulation, 3);
  assert.ok(simulation.state.stamina > 65);
  assert.equal(simulation.state.boosting, false);
  runFor(simulation, 2, { brake: true });
  assert.ok(simulation.state.speed < 7);
});

test('an exhausted sprint must be released before firing again', () => {
  const simulation = new Simulation({ mode: 'zen' });
  runFor(simulation, 6, { boost: true });
  assert.equal(simulation.state.boosting, false);
  assert.ok(simulation.state.stamina > 10, 'recharge must not stutter between sprint and rest');
  simulation.step(0.1, { boost: false });
  simulation.step(0.1, { boost: true });
  assert.equal(simulation.state.boosting, true);
});

test('a centered gate crossing scores once, builds flow, and replenishes hull', () => {
  const simulation = new Simulation();
  simulation.state.health = 50;
  simulation.objects = [{ id: 'test-gate', type: 'gate', x: riverCenter(0.5), z: 0.5, width: 6.2, radius: 0.14, passed: false }];
  simulation.step(0.1);
  assert.equal(simulation.state.gates, 1);
  assert.equal(simulation.state.combo, 1);
  assert.equal(simulation.state.cleanGates, 1);
  assert.equal(simulation.state.health, 53);
  assert.ok(simulation.state.score >= 200);
  assert.equal(simulation.consumeEvents().filter((e) => e.type === 'gate').length, 1);
  simulation.step(0.1);
  assert.equal(simulation.state.gates, 1);
  assert.equal(simulation.consumeEvents().filter((e) => e.type === 'gate').length, 0);
});

test('missing a gate breaks the multiplier without harming the hull', () => {
  const simulation = new Simulation();
  simulation.state.combo = 8;
  simulation.state.multiplier = 3;
  simulation.objects = [{ id: 'miss-gate', type: 'gate', x: riverCenter(0.5) + 7, z: 0.5, width: 6.2, radius: 0.14, passed: false }];
  simulation.step(0.1);
  assert.equal(simulation.state.gates, 0);
  assert.equal(simulation.state.combo, 0);
  assert.equal(simulation.state.multiplier, 1);
  assert.equal(simulation.state.health, 100);
  assert.equal(simulation.consumeEvents()[0].type, 'gate-missed');
});

test('overlapping collisions cause one hit during the invulnerability window', () => {
  const simulation = new Simulation();
  simulation.objects = [0, 1].map((id) => ({ id: `collision-${id}`, type: 'rock', x: riverCenter(0), z: 0.5, radius: 1.4, passed: false }));
  simulation.step(0.1);
  assert.equal(simulation.state.health, 71);
  assert.equal(simulation.state.hits, 1);
  assert.ok(simulation.state.invincible > 1.5);
  assert.equal(simulation.consumeEvents().filter((event) => event.type === 'hit').length, 1);
  simulation.objects = [];
  runFor(simulation, 2);
  assert.equal(simulation.state.invincible, 0);
});

test('free paddle has no hull damage from rocks or the riverbank', () => {
  const simulation = new Simulation({ mode: 'zen' });
  simulation.objects = [{ id: 'zen-rock', type: 'rock', x: riverCenter(0), z: 0.5, radius: 2.5, passed: false }];
  simulation.step(0.1);
  runFor(simulation, 8, { steer: 1 });
  assert.equal(simulation.state.health, 100);
  assert.equal(simulation.state.hits, 0);
  assert.equal(simulation.state.over, false);
  assert.ok(Math.abs(simulation.state.x - riverCenter(simulation.state.z)) < riverWidth(simulation.state.z));
});

test('a close, clean pass awards one near-miss bonus', () => {
  const simulation = new Simulation();
  simulation.objects = [{ id: 'close-rock', type: 'rock', x: riverCenter(5) + 2, z: 5, radius: 0.8, passed: false }];
  runFor(simulation, 1);
  assert.equal(simulation.state.nearMisses, 1);
  assert.equal(simulation.state.health, 100);
  assert.ok(simulation.consumeEvents().some((event) => event.type === 'near-miss' && event.score === 40));
});

test('log collision follows its full length rather than its center point', () => {
  const simulation = new Simulation();
  simulation.objects = [{ id: 'long-log', type: 'log', x: riverCenter(0) + 2, z: 0.6, radius: 0.36, length: 5, rotation: 0, passed: false }];
  simulation.step(0.1);
  assert.equal(simulation.state.health, 77);
  assert.equal(simulation.state.hits, 1);
});

test('an energy pickup restores resources and cannot be collected twice', () => {
  const simulation = new Simulation();
  simulation.state.stamina = 20;
  simulation.state.health = 70;
  simulation.objects = [{ id: 'pickup', type: 'energy', x: riverCenter(0), z: 1, radius: 0.55, passed: false }];
  simulation.step(0.1);
  assert.equal(simulation.state.health, 75);
  assert.ok(simulation.state.stamina > 52);
  assert.ok(simulation.state.score >= 75);
  simulation.step(0.1);
  assert.equal(simulation.state.health, 75);
  assert.equal(simulation.consumeEvents().filter((event) => event.type === 'pickup').length, 1);
});

test('game over is terminal until reset and emits its result once', () => {
  const simulation = new Simulation();
  simulation.state.health = 10;
  simulation.objects = [{ id: 'last-rock', type: 'rock', x: riverCenter(0), z: 0.5, radius: 1.4, passed: false }];
  simulation.step(0.1);
  assert.equal(simulation.state.health, 0);
  assert.equal(simulation.state.over, true);
  const finalZ = simulation.state.z;
  const events = simulation.consumeEvents();
  assert.equal(events.filter((event) => event.type === 'gameover').length, 1);
  simulation.step(0.1, { boost: true });
  assert.equal(simulation.state.z, finalZ);
  assert.deepEqual(simulation.consumeEvents(), []);
  simulation.reset({ seed: 55 });
  assert.equal(simulation.state.over, false);
  assert.equal(simulation.state.z, 0);
  assert.equal(simulation.state.health, 100);
});

test('bad or delayed frame times cannot teleport the kayak', () => {
  const simulation = new Simulation();
  simulation.step(Number.NaN);
  simulation.step(-1);
  simulation.step(Infinity);
  assert.equal(simulation.state.z, 0);
  simulation.step(60, { steer: NaN });
  assert.ok(simulation.state.z < 4);
  assert.ok(Number.isFinite(simulation.state.x));
});

test('biome changes are explicit events at the route milestones', () => {
  const simulation = new Simulation({ mode: 'zen' });
  simulation.state.z = 1499.9;
  simulation.state.x = riverCenter(1499.9);
  simulation.step(0.1);
  assert.equal(simulation.state.biomeIndex, 1);
  assert.ok(simulation.consumeEvents().some((event) => event.type === 'biome' && event.name === 'GRANITE GORGE'));
});

test('audio gracefully supports environments without Web Audio', async () => {
  const audio = new RiverAudio();
  audio.setMuted(true);
  audio.setVolume(7);
  assert.equal(audio.volume, 1);
  audio.setVolume(-1);
  assert.equal(audio.volume, 0);
  audio.setVolume(NaN);
  assert.equal(audio.volume, 0);
  assert.equal(await audio.start(), false);
  audio.update({ speed: 20 }, 0.1);
  audio.play('gate');
  audio.dispose();
});
