import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SETTINGS, PERSISTENCE_VERSION, STORAGE_KEYS,
  loadSettings, saveSettings, loadRecords, recordRun,
} from '../src/game/persistence.js';

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

const seed = (store, key, value, version = PERSISTENCE_VERSION) => store.setItem(key, JSON.stringify({ version, value }));

test('first launch uses independent default settings and empty records', () => {
  const store = storage();
  const settings = loadSettings(store);
  assert.deepEqual(settings, DEFAULT_SETTINGS);
  settings.quality = 'low';
  assert.equal(loadSettings(store).quality, 'high');
  assert.deepEqual(loadRecords(store), { bestDistance: 0, bestScore: 0, runs: 0, bestGates: 0 });
});

test('settings patches round-trip without resetting unrelated preferences', () => {
  const store = storage();
  saveSettings({ volume: 0.23, quality: 'balanced' }, store);
  saveSettings({ muted: true, shake: false }, store);
  assert.deepEqual(loadSettings(store), { quality: 'balanced', lighting: 'day', headlamp: true, volume: 0.23, muted: true, shake: false, ghost: true });
  const raw = JSON.parse(store.getItem(STORAGE_KEYS.settings));
  assert.equal(raw.version, PERSISTENCE_VERSION);
});

test('corrupt data and unknown schema versions safely use defaults', () => {
  const store = storage();
  store.setItem(STORAGE_KEYS.settings, '{broken');
  assert.deepEqual(loadSettings(store), DEFAULT_SETTINGS);
  seed(store, STORAGE_KEYS.settings, { quality: 'low', volume: 0.1 }, PERSISTENCE_VERSION + 1);
  assert.deepEqual(loadSettings(store), DEFAULT_SETTINGS);
  store.setItem(STORAGE_KEYS.records, 'null');
  assert.deepEqual(loadRecords(store), { bestDistance: 0, bestScore: 0, runs: 0, bestGates: 0 });
});

test('settings reject invalid types and constrain numeric volume', () => {
  const store = storage();
  seed(store, STORAGE_KEYS.settings, { quality: 'ultra', volume: 5, muted: 'false', shake: 0, extra: true });
  assert.deepEqual(loadSettings(store), { quality: 'high', lighting: 'day', headlamp: true, volume: 1, muted: false, shake: true, ghost: true });
  saveSettings({ volume: -2 }, store);
  assert.equal(loadSettings(store).volume, 0);
  saveSettings({ volume: NaN, muted: true }, store);
  assert.equal(loadSettings(store).volume, 0.65);
  assert.equal(loadSettings(store).muted, true);
});

test('ghost visibility defaults on for older settings and round-trips independently', () => {
  const store = storage();
  seed(store, STORAGE_KEYS.settings, { quality: 'low', shake: false });
  assert.equal(loadSettings(store).ghost, true);
  assert.equal(saveSettings({ ghost: false }, store).ghost, false);
  assert.equal(saveSettings({ volume: .2 }, store).ghost, false);
  assert.equal(saveSettings({ ghost: 'false' }, store).ghost, true);
  assert.equal(loadSettings(store).quality, 'low');
});

test('blocked storage retains settings and records for the current session', () => {
  const blocked = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  assert.doesNotThrow(() => saveSettings({ quality: 'low', volume: 0.1 }, blocked));
  assert.equal(loadSettings(blocked).quality, 'low');
  recordRun({ mode: 'expedition', distance: 400, score: 800, gates: 3 }, blocked);
  recordRun({ mode: 'expedition', distance: 300, score: 900, gates: 2 }, blocked);
  assert.deepEqual(loadRecords(blocked), { bestDistance: 400, bestScore: 900, runs: 2, bestGates: 3 });
});

test('a full storage quota keeps new results instead of reloading stale records', () => {
  const store = storage();
  recordRun({ mode: 'expedition', distance: 100, score: 200, gates: 1 }, store);
  store.setItem = () => { throw new Error('QuotaExceededError'); };
  recordRun({ mode: 'expedition', distance: 400, score: 800, gates: 3 }, store);
  recordRun({ mode: 'expedition', distance: 300, score: 900, gates: 2 }, store);
  assert.deepEqual(loadRecords(store), { bestDistance: 400, bestScore: 900, runs: 3, bestGates: 3 });
});

test('independent expedition records only improve while every outing is counted', () => {
  const store = storage();
  recordRun({ mode: 'expedition', distance: 1250.5, score: 3000, gates: 9 }, store);
  recordRun({ mode: 'expedition', distance: 900, score: 4000, gates: 7 }, store);
  const result = recordRun({ mode: 'zen', distance: 9999, score: 99999, gates: 90 }, store);
  assert.deepEqual(result, { bestDistance: 1250.5, bestScore: 4000, runs: 3, bestGates: 9 });
  assert.deepEqual(loadRecords(store), result);
});

test('damaged records cannot introduce negative, fractional, or unbounded counters', () => {
  const store = storage();
  seed(store, STORAGE_KEYS.records, { bestDistance: -50, bestScore: 12.9, runs: 1e30, bestGates: '18' });
  assert.deepEqual(loadRecords(store), { bestDistance: 0, bestScore: 12, runs: 1e9, bestGates: 0 });
  const result = recordRun({ mode: 'expedition', distance: Infinity, score: NaN, gates: -8 }, store);
  assert.deepEqual(result, { bestDistance: 0, bestScore: 12, runs: 1e9, bestGates: 0 });
});

test('invalid run arguments and absent browser storage never throw', () => {
  const store = storage();
  assert.deepEqual(recordRun(null, store), loadRecords(store));
  assert.deepEqual(recordRun({ mode: 'unknown' }, store), loadRecords(store));
  assert.doesNotThrow(() => loadSettings());
  assert.doesNotThrow(() => loadRecords());
  assert.doesNotThrow(() => saveSettings(null));
});

test('lighting defaults to daylight for older saves and survives unrelated patches', () => {
  const store=storage();
  seed(store, STORAGE_KEYS.settings, {quality:'balanced',shake:false});
  assert.equal(loadSettings(store).lighting,'day');
  assert.equal(saveSettings({lighting:'night'},store).lighting,'night');
  assert.equal(saveSettings({muted:true},store).lighting,'night');
  assert.equal(loadSettings(store).quality,'balanced');
  assert.equal(saveSettings({lighting:'invalid'},store).lighting,'day');
  assert.equal(saveSettings({lighting:true},store).lighting,'day');
});

test('headlamp preference is independent of lighting and graphics settings',()=>{
  const store=storage();
  assert.equal(loadSettings(store).headlamp,true);
  assert.equal(saveSettings({headlamp:false},store).headlamp,false);
  assert.equal(saveSettings({lighting:'night',quality:'low'},store).headlamp,false);
  assert.equal(saveSettings({lighting:'day'},store).headlamp,false);
  assert.equal(saveSettings({headlamp:'off'},store).headlamp,true);
});
