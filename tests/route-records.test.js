import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRouteRecords, recordRouteRun, loadRecords, MAX_ROUTE_RECORDS, STORAGE_KEYS, PERSISTENCE_VERSION } from '../src/game/persistence.js';

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}
const outing = (seed, distance = 120, score = 240, gates = 1) => ({ seed, distance, score, gates, mode: 'expedition' });

test('route records isolate seeds, retain independent bests and report the prior best', () => {
  const store = storage();
  assert.deepEqual(loadRouteRecords(store), []);
  assert.deepEqual(recordRouteRun(outing(0), store), {
    previous: null, current: { seed: 0, attempts: 1, bestDistance: 120, bestScore: 240, bestGates: 1 }
  });
  recordRouteRun(outing(0xffffffff, 500, 300, 4), store);
  const next = recordRouteRun(outing(0, 100, 900, 3), store);
  assert.deepEqual(next.previous, { seed: 0, attempts: 1, bestDistance: 120, bestScore: 240, bestGates: 1 });
  assert.deepEqual(next.current, { seed: 0, attempts: 2, bestDistance: 120, bestScore: 900, bestGates: 3 });
  assert.deepEqual(loadRouteRecords(store).map(x => x.seed), [0, 0xffffffff]);
  assert.deepEqual(loadRecords(store), { bestDistance: 0, bestScore: 0, runs: 0, bestGates: 0 });
});

test('free paddle, tiny outings and invalid seeds never create or change course records', () => {
  const store = storage();
  recordRouteRun(outing(42), store);
  const before = loadRouteRecords(store);
  for (const state of [null, {}, {...outing(42, 9000, 90000, 90), mode: 'zen'}, outing(42, 1), outing(42, NaN), outing(-1), outing(2 ** 32), outing('42'), outing(1.1)]) {
    assert.equal(recordRouteRun(state, store), null);
  }
  assert.deepEqual(loadRouteRecords(store), before);
});

test('history is bounded by recency, revisiting a course moves it to the front', () => {
  const store = storage();
  for (let seed = 0; seed < MAX_ROUTE_RECORDS; seed++) recordRouteRun(outing(seed), store);
  recordRouteRun(outing(0), store);
  recordRouteRun(outing(MAX_ROUTE_RECORDS), store);
  const records = loadRouteRecords(store);
  assert.equal(records.length, MAX_ROUTE_RECORDS);
  assert.deepEqual(records.slice(0, 2).map(x => x.seed), [MAX_ROUTE_RECORDS, 0]);
  assert.ok(!records.some(x => x.seed === 1));
  assert.ok(store.getItem(STORAGE_KEYS.routeRecords).length < 8192);
});

test('malformed storage is sanitized, deduplicated and isolated from caller mutations', () => {
  const store = storage();
  store.setItem(STORAGE_KEYS.routeRecords, JSON.stringify({ version: PERSISTENCE_VERSION, value: { entries: [
    {seed: 0, attempts: 3.8, bestDistance: 123, bestScore: 1e99, bestGates: -1, extra: 'ignored'},
    {seed: 0, attempts: 10, bestDistance: 9000},
    {seed: -1, attempts: 2, bestDistance: 99},
    {seed: 2, attempts: 1, bestDistance: 0},
    {seed: 3, attempts: '5', bestDistance: 99},
    null
  ] }}));
  const result = loadRouteRecords(store);
  assert.deepEqual(result, [{seed: 0, attempts: 3, bestDistance: 123, bestScore: 1e12, bestGates: 0}]);
  result[0].bestDistance = 10000;
  assert.equal(loadRouteRecords(store)[0].bestDistance, 123);
  store.setItem(STORAGE_KEYS.routeRecords, 'invalid json');
  // The existing persistence fallback preserves the last known good session value.
  assert.equal(loadRouteRecords(store)[0].bestDistance, 123);
  store.setItem(STORAGE_KEYS.routeRecords, JSON.stringify({ version: 99, value: { entries: result } }));
  assert.deepEqual(loadRouteRecords(store), []);
});

test('a quota failure preserves and isolates the newest course record in memory', () => {
  const store = storage();
  recordRouteRun(outing(42), store);
  store.setItem = () => { throw Error('Quota exceeded'); };
  const result = recordRouteRun(outing(42, 300, 600, 2), store);
  result.current.attempts = 999;
  result.previous.bestScore = 999;
  assert.deepEqual(loadRouteRecords(store), [{ seed: 42, attempts: 2, bestDistance: 300, bestScore: 600, bestGates: 2 }]);
  recordRouteRun(outing(42, 100, 200, 1), store);
  assert.equal(loadRouteRecords(store)[0].attempts, 3);
});
