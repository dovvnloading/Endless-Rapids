import assert from 'node:assert/strict';
import test from 'node:test';
import { ENCOUNTERS, ENCOUNTER_CATALOG, RiverEncounters, generateEncounterSector } from '../src/game/encounters.js';
import { riverCenter, riverWidth } from '../src/game/river.js';
import { Simulation } from '../src/game/simulation.js';

const stateAt = (z, patch = {}) => ({ x: riverCenter(z), z, distance: z, ...patch });
const traverse = (director, to, step = 20, options) => {
  const events = [];
  for (let z = 0; z <= to; z += step) {
    director.update(stateAt(z), 1 / 60, options);
    events.push(...director.consumeEvents());
  }
  return events;
};

test('the catalog contains distinct, frozen journal entries and all scene kinds', () => {
  const expected = ['angler', 'camp', 'deer', 'otters', 'heron', 'ranger', 'cabin', 'cairn', 'bigfoot', 'tracks'];
  assert.deepEqual(ENCOUNTER_CATALOG.map(entry => entry.id).sort(), expected.sort());
  assert.ok(Object.isFrozen(ENCOUNTER_CATALOG));
  for (const entry of ENCOUNTER_CATALOG) {
    assert.ok(Object.isFrozen(entry));
    for (const key of ['name', 'category', 'rarity', 'description', 'hint']) assert.ok(entry[key].length > 0);
  }
});

test('scenes reproduce independently by seed and sector, including out of order', () => {
  const first = Array.from({ length: 40 }, (_, index) => generateEncounterSector(491, index));
  const same = [...first].reverse().map(site => generateEncounterSector(491, site.index)).reverse();
  const other = first.map(site => generateEncounterSector(492, site.index));
  assert.deepEqual(first, same);
  assert.notDeepEqual(first, other);
  const director = new RiverEncounters({ seed: 491 });
  const initial = structuredClone(director.sites);
  director.update(stateAt(1500), 1 / 60);
  director.reset(491);
  assert.deepEqual(director.sites, initial);
  assert.equal(director.count, 0);
  assert.deepEqual(director.consumeEvents(), []);
});

test('an angler introduces river life early and each chapter varies the ordinary scenes', () => {
  for (let seed = 0; seed < 24; seed++) {
    const opening = generateEncounterSector(seed, 0);
    assert.equal(opening.kind, 'angler');
    assert.ok(opening.z > 60 && opening.z < 100);
    for (let chapter = 0; chapter < 4; chapter++) {
      const scenes = Array.from({ length: 10 }, (_, slot) => generateEncounterSector(seed, chapter * 10 + slot));
      assert.equal(new Set(scenes.map(site => site.kind)).size, 10);
      for (let index = 1; index < scenes.length; index++) assert.ok(scenes[index].z - scenes[index - 1].z >= 150);
    }
  }
});

test('Bigfoot opportunities are rare, reachable, and preceded by tracks on the same bank', () => {
  for (let seed = 0; seed < 40; seed++) {
    let previous;
    for (let chapter = 0; chapter < 8; chapter++) {
      const scenes = Array.from({ length: 10 }, (_, slot) => generateEncounterSector(seed, chapter * 10 + slot));
      const watchers = scenes.filter(site => site.kind === 'bigfoot');
      assert.equal(watchers.length, 1, 'one opportunity per chapter');
      const watcher = watchers[0];
      const clue = scenes.find(site => site.kind === 'tracks');
      assert.equal(clue.index, watcher.index - 1);
      assert.equal(clue.side, watcher.side);
      assert.ok(watcher.z - clue.z >= 150 && watcher.z - clue.z <= 210);
      if (chapter === 0) assert.ok(watcher.z < 1800);
      if (previous) assert.ok(watcher.z - previous.z >= 1500 && watcher.z - previous.z <= 2100);
      previous = watcher;
    }
  }
});

test('every scene is finite, well clear of the channel, and belongs to its local biome', () => {
  for (let sector = 0; sector < 600; sector++) {
    const site = generateEncounterSector(911, sector);
    assert.ok([site.x, site.z, site.offset, site.seed, site.phase, site.reaction].every(Number.isFinite));
    assert.ok(site.side === -1 || site.side === 1);
    assert.ok(site.offset >= 1.5 && site.offset <= 5.8);
    assert.ok((site.x - riverCenter(site.z)) * site.side > riverWidth(site.z) + 1.4);
    const expectedShore = riverCenter(site.z) + site.side * (riverWidth(site.z) + .2 + Math.sin(site.z * .19 + site.side) * .19);
    assert.ok(Math.abs(site.x - expectedShore - site.side * site.offset) < 1e-9);
    assert.equal(site.biomeIndex, Math.floor(site.z / 1500) % 3);
  }
});

test('biome weighting changes scene order without changing the ordinary scene set', () => {
  // Across many seeds, rocky-reach openings favor trail markers and herons;
  // autumn openings favor deer and camps. Check a population, not one seed.
  const counts = [Object.create(null), Object.create(null), Object.create(null)];
  for (let seed = 0; seed < 800; seed++) {
    for (const sector of [10, 20, 30]) {
      const site = generateEncounterSector(seed, sector);
      counts[site.biomeIndex][site.kind] = (counts[site.biomeIndex][site.kind] || 0) + 1;
    }
  }
  assert.ok(counts[1].cairn > counts[2].cairn);
  assert.ok(counts[2].deer > counts[1].deer);
  assert.ok(counts[2].camp > counts[1].camp);
});

test('observation fires once on approach and leaves gameplay state untouched', () => {
  const director = new RiverEncounters({ seed: 17 });
  const site = director.sites[0];
  director.update(stateAt(site.z - 61), 1 / 60);
  assert.equal(director.consumeEvents().length, 0);
  const state = Object.freeze(stateAt(site.z - 59, { score: 100, health: 50, stamina: 40 }));
  director.update(state, 1 / 60);
  const events = director.consumeEvents();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'sighting');
  assert.equal(events[0].kind, 'angler');
  assert.equal(events[0].id, site.id);
  assert.equal(events[0].distance, state.z);
  assert.equal(director.count, 1);
  assert.equal(director.counts.angler, 1);
  assert.equal(state.score, 100);
  assert.equal(state.health, 50);
  for (let i = 0; i < 20; i++) director.update(stateAt(site.z - 59 + i), 1 / 60);
  assert.deepEqual(director.consumeEvents(), []);
  assert.equal(director.count, 1);
});

test('menu, paused, zero-duration, and completed runs never discover scenes', () => {
  for (const [patch, dt, options] of [
    [{ screen: 'menu' }, 1 / 60, {}], [{ paused: true }, 1 / 60, {}],
    [{ screen: 'paused' }, 1 / 60, {}], [{ screen: 'results' }, 1 / 60, {}],
    [{ over: true }, 1 / 60, {}], [{}, 0, {}], [{}, 1 / 60, { discover: false }],
  ]) {
    const director = new RiverEncounters({ seed: 19 });
    const z = director.sites[0].z - 55;
    director.update(stateAt(z, patch), dt, options);
    assert.equal(director.count, 0);
    assert.deepEqual(director.consumeEvents(), []);
    director.update(stateAt(z), 1 / 60);
    assert.equal(director.count, 1, 'a later real observation still works');
  }
});

test('reaction is monotonic, freezes with pause, and keeps Bigfoot visible at observation', () => {
  const director = new RiverEncounters({ seed: 82 });
  const watcher = Array.from({ length: 10 }, (_, index) => generateEncounterSector(82, index)).find(site => site.kind === 'bigfoot');
  director.update(stateAt(watcher.z - 100), 1 / 60);
  let live = director.sites.find(site => site.id === watcher.id);
  assert.equal(live.reaction, 0);
  director.update(stateAt(watcher.z - 59), 1 / 60);
  live = director.sites.find(site => site.id === watcher.id);
  assert.ok(live.reaction > .2 && live.reaction < .4);
  assert.equal(director.consumeEvents().filter(event => event.kind === 'bigfoot').length, 1);
  const beforePause = live.reaction;
  director.update(stateAt(watcher.z - 20, { paused: true }), 1 / 60);
  assert.equal(live.reaction, beforePause);
  director.update(stateAt(watcher.z - 20), 1 / 60);
  assert.ok(live.reaction > .55);
  const beforeRewind = live.reaction;
  director.update(stateAt(watcher.z - 40), 1 / 60);
  assert.equal(live.reaction, beforeRewind);
});

test('streaming, event queues, and observation memory stay bounded on long outings', () => {
  const director = new RiverEncounters({ seed: 78 });
  for (let z = 0; z < 2e6; z += 37) {
    director.update(stateAt(z), 1 / 60);
    assert.ok(director.sites.length <= 3);
    assert.ok(director._sectors.size <= 4);
    assert.ok(director.events.length <= ENCOUNTERS.maxQueuedEvents);
    assert.ok(director.sites.every(site => site.z >= z - ENCOUNTERS.keepBehind && site.z <= z + ENCOUNTERS.visibleAhead));
  }
  assert.ok(director.count > 10000);
  assert.equal(Object.keys(director.counts).length, ENCOUNTER_CATALOG.length);
  const before = director.count;
  director.consumeEvents();
  traverse(director, 1800);
  assert.equal(director.count, before, 'rewinding to a retired site cannot count it again');
});

test('invalid inputs do nothing and large position jumps do not backfill unseen sightings', () => {
  const director = new RiverEncounters({ seed: 55 });
  const initial = structuredClone(director.sites);
  for (const invalid of [null, {}, { x: 0, z: NaN }, { x: Infinity, z: 20 }, { x: 0, z: -10 }, { x: 0, z: 1e308 }]) director.update(invalid, 1 / 60);
  for (const dt of [NaN, Infinity, -1]) director.update(stateAt(100), dt);
  assert.deepEqual(director.sites, initial);
  assert.deepEqual(director.consumeEvents(), []);
  assert.equal(generateEncounterSector(55, -1), null);
  assert.equal(generateEncounterSector(55, 1.1), null);
  assert.equal(generateEncounterSector(55, Infinity), null);
  director.update(stateAt(80000), 1 / 60);
  const events = director.consumeEvents();
  assert.ok(events.length <= 1);
  assert.ok(events.every(event => event.z >= 79992 && event.z <= 80060));
});

test('coarse and fine approach steps observe the same scenes without changing the simulation', () => {
  const fine = new RiverEncounters({ seed: 219 });
  const coarse = new RiverEncounters({ seed: 219 });
  assert.deepEqual(traverse(fine, 8000, 2).map(event => event.id), traverse(coarse, 8000, 25).map(event => event.id));
  const first = new Simulation({ seed: 219, mode: 'zen' });
  const second = new Simulation({ seed: 219, mode: 'zen' });
  const scenes = new RiverEncounters({ seed: 219 });
  for (let frame = 0; frame < 180; frame++) {
    first.step(1 / 60, { steer: .1 });
    second.step(1 / 60, { steer: .1 });
    scenes.update(first.state, 1 / 60);
  }
  assert.deepEqual(first.state, second.state);
  assert.deepEqual(first.objects, second.objects);
  assert.deepEqual(first.consumeEvents(), second.consumeEvents());
});
