import assert from 'node:assert/strict';
import test from 'node:test';
import { ENCOUNTER_CATALOG } from '../src/game/encounters.js';
import { loadJournal, recordSighting, loadRecords, recordRun, STORAGE_KEYS, PERSISTENCE_VERSION } from '../src/game/persistence.js';

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}
const sighting = (kind = 'angler', distance = 60) => ({ type: 'sighting', kind, distance });
const save = (store, value, version = PERSISTENCE_VERSION) => store.setItem(STORAGE_KEYS.journal, JSON.stringify({ version, value }));
const empty = { entries: {}, discovered: 0, totalSightings: 0 };

test('a fresh journal starts empty and returned entries are independent', () => {
  const store = storage();
  assert.deepEqual(loadJournal(store), empty);
  const journal = recordSighting(sighting(), store);
  journal.entries.angler.count = 100;
  journal.entries.deer = { count: 50, firstDistance: 0, lastDistance: 0 };
  assert.equal(loadJournal(store).entries.angler.count, 1);
  assert.equal(loadJournal(store).discovered, 1);
  assert.equal(JSON.parse(store.getItem(STORAGE_KEYS.journal)).version, PERSISTENCE_VERSION);
});

test('observations preserve first distance, update latest distance, and derive totals', () => {
  const store = storage();
  recordSighting(sighting('angler', 82.5), store);
  recordSighting(sighting('deer', 248), store);
  recordSighting(sighting('angler', 480), store);
  const journal = recordSighting(sighting('angler', 72), store);
  assert.deepEqual(journal, {
    entries: {
      angler: { count: 3, firstDistance: 82.5, lastDistance: 72 },
      deer: { count: 1, firstDistance: 248, lastDistance: 248 },
    }, discovered: 2, totalSightings: 4,
  });
  assert.deepEqual(loadJournal(store), journal);
});

test('only catalog kinds and numeric sighting details are persisted', () => {
  const store = storage();
  recordSighting({ ...sighting(), name: '<img src=x>', description: 'untrusted', id: 'unbounded arbitrary text', extra: true }, store);
  const raw = JSON.parse(store.getItem(STORAGE_KEYS.journal));
  assert.deepEqual(raw.value, { entries: { angler: { count: 1, firstDistance: 60, lastDistance: 60 } } });
  for (const event of [null, [], {}, sighting('__proto__'), sighting('unknown'), { ...sighting(), type: 'hit' }, sighting('deer', NaN), sighting('deer', Infinity), sighting('deer', -1), sighting('deer', '60')]) {
    assert.deepEqual(recordSighting(event, store), loadJournal(store));
  }
  assert.equal(loadJournal(store).totalSightings, 1);
});

test('corrupt, oversized and future journal envelopes fail safely', () => {
  for (const raw of ['{bad', 'null', '[]', 'x'.repeat(8193), JSON.stringify({ version: 99, value: { entries: { angler: { count: 2 } } } }), JSON.stringify({ version: 1, value: [] })]) {
    const store = storage();
    store.setItem(STORAGE_KEYS.journal, raw);
    assert.deepEqual(loadJournal(store), empty);
  }
});

test('stored counters are bounded and unrecognized entries cannot enter the journal', () => {
  const store = storage();
  save(store, {
    entries: {
      angler: { count: 4.8, firstDistance: -5, lastDistance: 1e30, name: 'not retained' },
      deer: { count: 1e30, firstDistance: 100, lastDistance: 'bad' },
      otters: { count: -1, firstDistance: 200 },
      camp: { count: '1' },
      bigfoot: null,
      intruder: { count: 999 },
    }, discovered: 500, totalSightings: -1,
  });
  assert.deepEqual(loadJournal(store), {
    entries: {
      angler: { count: 4, firstDistance: 0, lastDistance: 1e9 },
      deer: { count: 1e6, firstDistance: 100, lastDistance: 100 },
    }, discovered: 2, totalSightings: 1000004,
  });
});

test('blocked storage retains new discoveries and nested cache values stay isolated', () => {
  const blocked = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } };
  const first = recordSighting(sighting('bigfoot', 1280), blocked);
  first.entries.bigfoot.count = 0;
  const loaded = loadJournal(blocked);
  loaded.entries.bigfoot.firstDistance = 999;
  recordSighting(sighting('angler', 1460), blocked);
  assert.deepEqual(loadJournal(blocked).entries.bigfoot, { count: 1, firstDistance: 1280, lastDistance: 1280 });
  assert.equal(loadJournal(blocked).totalSightings, 2);
});

test('quota failure does not roll a journal back to its last successful save', () => {
  const store = storage();
  recordSighting(sighting('angler', 60), store);
  store.setItem = () => { throw Error('quota exceeded'); };
  recordSighting(sighting('bigfoot', 1400), store);
  recordSighting(sighting('angler', 1800), store);
  const loaded = loadJournal(store);
  assert.equal(loaded.discovered, 2);
  assert.equal(loaded.totalSightings, 3);
  assert.equal(loaded.entries.angler.lastDistance, 1800);
});

test('mutating a loaded journal cannot corrupt its fallback if storage becomes denied', () => {
  const store = storage();
  recordSighting(sighting(), store);
  const loaded = loadJournal(store);
  loaded.entries.angler.count = 99;
  store.getItem = () => { throw Error('permission revoked'); };
  assert.equal(loadJournal(store).entries.angler.count, 1);
});

test('journal and competitive records remain independent in both outing modes', () => {
  const store = storage();
  recordRun({ mode: 'expedition', distance: 120, score: 250, gates: 1 }, store);
  const before = loadRecords(store);
  for (const entry of ENCOUNTER_CATALOG) recordSighting(sighting(entry.id, 1000), store);
  assert.deepEqual(loadRecords(store), before);
  assert.equal(loadJournal(store).discovered, ENCOUNTER_CATALOG.length);
  recordRun({ mode: 'zen', distance: 3000, score: 9000, gates: 40 }, store);
  assert.equal(loadRecords(store).bestScore, 250);
  assert.equal(loadJournal(store).totalSightings, ENCOUNTER_CATALOG.length);
  assert.deepEqual(loadJournal(storage()), empty);
});

test('absent browser storage and invalid observations never prevent play', () => {
  assert.doesNotThrow(() => loadJournal());
  assert.doesNotThrow(() => recordSighting(null));
  const store = storage();
  const journal = recordSighting(sighting('cairn', 1e30), store);
  assert.equal(journal.entries.cairn.lastDistance, 1e9);
});
