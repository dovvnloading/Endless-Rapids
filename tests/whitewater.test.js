import assert from 'node:assert/strict';
import test from 'node:test';
import { Simulation, GAME } from '../src/game/simulation.js';
import { hazardExtent, makeRapid, rapidGradeAt, rapidLineAt, RAPID_PATTERNS } from '../src/game/whitewater.js';
import { weatherAt } from '../src/game/weather.js';
import { clamp, riverCenter, riverWidth } from '../src/game/river.js';
import { TRIALS, evaluateTrial } from '../src/game/trials.js';

function advance(simulation, seconds, input = {}, dt = 1 / 60) {
  for (let frame = 0; frame < Math.round(seconds / dt); frame++) simulation.step(dt, input);
}

function pilot(simulation, finish) {
  for (let frame = 0; frame < 45_000 && !simulation.state.over && simulation.state.z < finish; frame++) {
    const s = simulation.state;
    const rapid = simulation.rapids.find(r => s.z >= r.sectorStart && s.z <= r.sectorStart + GAME.sectorLength);
    const gate = simulation.objects.find(o => o.type === 'gate' && o.z > s.z);
    const lookZ = Math.min(s.z + 7, rapid ? rapid.sectorStart + GAME.sectorLength : Infinity);
    const target = rapid ? rapidLineAt(rapid, lookZ) - (riverCenter(lookZ) - riverCenter(s.z)) :
      gate ? gate.x - (riverCenter(gate.z) - riverCenter(s.z)) : riverCenter(s.z);
    simulation.step(1 / 60, { steer: clamp((target - s.x) * 0.5 - s.velocityX * 0.1, -1, 1),
      brake: Boolean(s.rapid && s.rapid.grade >= 4) }, finish);
  }
}

test('the expanded river progresses through six distinct rapid patterns and classes II–V', () => {
  const patterns = new Set(), grades = new Set();
  for (let seed = 0; seed < 10; seed++) for (let index = 0; index < 65; index++) {
    const rapid = makeRapid(seed, index, -0.2, 0.2);
    if (index === 0 || index % 5 === 4) { assert.equal(rapid, null); continue; }
    patterns.add(rapid.pattern); grades.add(rapid.grade);
    assert.ok(rapid.start < rapid.end && rapid.end < (index + 1) * GAME.sectorLength);
    assert.ok(Math.abs(rapidLineAt(rapid, index * 110) - (riverCenter(index * 110) - riverWidth(index * 110) * 0.2)) < 1e-8);
    assert.ok(Math.abs(rapidLineAt(rapid, (index + 1) * 110) - (riverCenter((index + 1) * 110) + riverWidth((index + 1) * 110) * 0.2)) < 1e-8);
  }
  assert.equal(patterns.size, RAPID_PATTERNS.length);
  assert.deepEqual([...grades].sort(), [2, 3, 4, 5]);
  assert.deepEqual([130, 440, 1100, 2200].map(rapidGradeAt), [2, 3, 4, 5]);
});

test('hazards reserve a navigable tongue at every motion phase, stay inside banks, and stream within bounds', () => {
  const types = new Set();
  let checked = 0;
  for (const seed of [0, 1, 42, 31803, 60421, 88007, 0xffffffff]) {
    const sim = new Simulation({ seed, mode: 'zen' });
    const seen = new Set();
    for (let z = 0; z < 7500; z += 110) {
      sim.state.z = z; sim.state.distance = z; sim.state.x = riverCenter(z);
      sim.step(1 / 120);
      assert.ok(sim.objects.length < 90);
      assert.ok(sim.rapids.length < 6);
      for (const object of sim.objects) {
        assert.ok(object.z >= sim.state.z - GAME.keepBehind);
        assert.ok(object.z <= sim.state.z + GAME.visibleAhead);
        if (['gate', 'energy'].includes(object.type) || seen.has(object.id)) continue;
        seen.add(object.id); types.add(object.type); checked++;
        const extent = hazardExtent(object), x = object.baseX;
        assert.ok(Math.abs(x - riverCenter(object.z)) + extent < riverWidth(object.z), object.id + ' bank margin');
        assert.ok(Math.abs(x - object.safeX) >= extent + 2.35 - 1e-8, object.id + ' reserved tongue');
        for (const phase of [-1, 0, 1]) {
          const moving = { ...object, x: x + (object.amplitude || 0) * phase };
          assert.ok(sim._separation(moving, object.safeX, object.z) > GAME.boatRadius + 1.7);
        }
      }
    }
  }
  assert.ok(checked > 2500, 'exercise thousands of generated obstacles');
  assert.deepEqual([...types].sort(), ['log', 'rock', 'strainer', 'sweeper', 'wave', 'whirlpool']);
});

test('bracing turns a damaging wave into a controllable crossing and timely bracing earns one bonus', () => {
  const make = () => {
    const sim = new Simulation({ seed: 42 });
    sim.objects = [{ id: 'wave-test', type: 'wave', x: riverCenter(4), z: 4,
      radius: 0.62, length: 5, rotation: 0, passed: false, hit: false }];
    return sim;
  };
  const exposed = make(); advance(exposed, 1);
  assert.equal(exposed.state.hits, 1);
  assert.equal(exposed.state.health, 84);
  const timed = make(); advance(timed, 1, { brake: true });
  assert.equal(timed.state.health, 100);
  assert.equal(timed.state.perfectBraces, 1);
  assert.equal(timed.consumeEvents().filter(e => e.type === 'perfect-brace').length, 1);
  advance(timed, 1, { brake: true });
  assert.equal(timed.state.perfectBraces, 1, 'a single crest never farms bonus points');
  const held = make(); held._braceHold = 2; advance(held, 1, { brake: true });
  assert.equal(held.state.health, 100);
  assert.equal(held.state.perfectBraces, 0);
  assert.equal(held.consumeEvents().filter(e => e.type === 'brace').length, 1);
});

test('whirlpools pull laterally toward their core and a brace resists that pull', () => {
  const drift = brake => {
    const plain = new Simulation(), hole = new Simulation();
    plain.objects = [];
    hole.objects = [{ id: 'eddy-test', type: 'whirlpool', x: riverCenter(0) + 3.2,
      z: 1.2, radius: 1.1, passed: false }];
    advance(plain, 0.1, { brake }); advance(hole, 0.1, { brake });
    return hole.state.x - plain.state.x;
  };
  const unbraced = drift(false), braced = drift(true);
  assert.ok(unbraced > 0.05);
  assert.ok(braced > 0 && braced < unbraced * 0.4);
});

test('clean rapid rewards are granted once, and a reachable skilled line survives class V', () => {
  const sim = new Simulation({ seed: 88007 });
  pilot(sim, 2750);
  assert.equal(sim.state.over, false);
  assert.ok(sim.state.distance >= 2750);
  assert.equal(sim.state.rapidsCleared, 19);
  assert.equal(sim.state.cleanRapids, 19);
  assert.equal(sim.state.hits, 0);
  const events = sim.consumeEvents();
  assert.equal(events.filter(e => e.type === 'rapid-clear').length, 19);
  assert.equal(events.filter(e => e.type === 'rapid-start').length, 19);
  assert.ok(events.some(e => e.type === 'rapid-warning' && e.grade === 5));
  assert.ok(events.some(e => e.type === 'weather' && e.weather === 'storm'));
  const before = sim.state.rapidsCleared;
  sim.step(1 / 60);
  assert.equal(sim.state.rapidsCleared, before);
});

test('all three wildwater gold medals are attainable through real steering and bracing', () => {
  for (const trial of TRIALS.slice(3)) {
    const sim = new Simulation({ seed: trial.seed, ruleset: trial.ruleset });
    pilot(sim, trial.distance);
    const result = evaluateTrial(trial, sim.state);
    assert.equal(result?.status, 'finished', trial.name + ' reaches its finish');
    assert.equal(result?.medal, 3, trial.name + ' gold uses actual simulation outcomes');
    assert.ok(sim.state.distance >= trial.distance && sim.state.distance < trial.distance + 0.4,
      'finish stops at the actual crossing substep');
  }
});

test('holding brace alone cannot complete the severe trials without choosing a line', () => {
  for (const trial of TRIALS.slice(4)) {
    const sim = new Simulation({ seed: trial.seed, ruleset: trial.ruleset });
    for (let frame = 0; frame < 80_000 && !sim.state.over && sim.state.z < trial.distance; frame++)
      sim.step(1 / 60, { brake: true }, trial.distance);
    assert.equal(sim.state.over, true, trial.name + ' still requires steering');
    assert.equal(evaluateTrial(trial, sim.state)?.medal, 0);
  }
});

test('rough off-line water depletes stability; bracing restores control without random damage', () => {
  const setup = () => {
    const sim = new Simulation({ seed: 73, mode: 'zen' });
    const rapid = makeRapid(73, 21, 0, 0);
    sim.rapids = [rapid]; sim.state.rapids = sim.rapids;
    sim.state.z = rapid.start + 20; sim.state.distance = sim.state.z;
    sim.state.x = rapidLineAt(rapid, sim.state.z) + 6;
    sim.state.stability = 60; sim.objects = [];
    return sim;
  };
  const rough = setup(), braced = setup();
  for (let i = 0; i < 120; i++) {
    rough._updateConditions(1 / 120, { brake: false, boost: true });
    braced._updateConditions(1 / 120, { brake: true, boost: false });
  }
  assert.ok(rough.state.stability < 25);
  assert.ok(braced.state.stability > 60);
  assert.equal(rough.state.health, 100, 'free paddle remains damage free');
});

test('weather fronts are reproducible, forecast the next condition, and transition continuously', () => {
  const conditions = new Set();
  for (let z = 0; z < 4000; z += 7) {
    const weather = weatherAt(31803, z, 50);
    assert.deepEqual(weather, weatherAt(31803, z, 50));
    conditions.add(weather.id);
    for (const key of ['rain', 'fog', 'storm', 'lightning', 'visibility', 'transition'])
      assert.ok(weather[key] >= 0 && weather[key] <= 1, key);
    assert.ok(Math.abs(weather.wind) <= 1);
    assert.ok(weather.distanceToChange >= 0 && weather.nextName.length > 0);
  }
  assert.deepEqual([...conditions].sort(), ['clear', 'fog', 'rain', 'storm', 'wind']);
  for (const z of [180, 540, 900, 1260, 1620, 1980]) {
    const before = weatherAt(42, z - 0.001, 50), after = weatherAt(42, z + 0.001, 50);
    for (const key of ['rain', 'fog', 'storm', 'wind']) assert.ok(Math.abs(before[key] - after[key]) < 0.001);
  }
  assert.ok(Array.from({ length: 1100 }, (_, i) => weatherAt(42, 1450, i / 100).lightning).some(x => x > 0.8));
});

test('simulation substeps keep weather, moving hazards, and whitewater outcomes independent of render rate', () => {
  const slow = new Simulation({ seed: 491, mode: 'zen' }), fast = new Simulation({ seed: 491, mode: 'zen' });
  advance(slow, 140, { steer: 0.09 }, 1 / 30);
  advance(fast, 140, { steer: 0.09 }, 1 / 120);
  for (const key of ['z', 'x', 'speed', 'score', 'stability', 'rapidsCleared', 'cleanRapids'])
    assert.ok(Math.abs(slow.state[key] - fast.state[key]) < 1e-7, key);
  assert.deepEqual(slow.state.weather, fast.state.weather);
  assert.deepEqual(slow.objects, fast.objects);
  const frozen = JSON.stringify(slow.state), objects = JSON.stringify(slow.objects);
  slow.step(0); slow.step(NaN);
  assert.equal(JSON.stringify(slow.state), frozen);
  assert.equal(JSON.stringify(slow.objects), objects);
  slow.reset(); fast.reset();
  assert.deepEqual(slow.state, fast.state);
  assert.deepEqual(slow.objects, fast.objects);
});

test('classic routes retain their own rules and reset without enabling whitewater', () => {
  const legacy = new Simulation({ seed: 42, ruleset: 'classic' });
  assert.equal(legacy.state.ruleset, 'classic');
  assert.deepEqual(legacy.rapids, []);
  assert.ok(legacy.objects.every(o => ['rock', 'log', 'gate', 'energy'].includes(o.type)));
  legacy.state.z = 1400; legacy.state.distance = 1400; legacy.state.x = riverCenter(1400);
  legacy.step(1 / 60, { brake: true });
  assert.equal(legacy.state.weather.wind, 0);
  assert.equal(legacy.state.weather.rain, 0);
  assert.equal(legacy.state.rapid, null);
  legacy.reset();
  assert.equal(legacy.state.ruleset, 'classic');
  assert.deepEqual(legacy.rapids, []);
});
