import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyRoute, formatRouteCode, parseRouteCode, PREVIEW_DISTANCE, previewRoute, readRouteLink, routeLink } from '../src/game/routes.js';
import { Simulation } from '../src/game/simulation.js';
import { riverCenter, riverWidth } from '../src/game/river.js';

test('canonical codes preserve every uint32 bit, including zero', () => {
  for (const seed of [0, 1, 42, 0x7fffffff, 0x80000000, 0xffffffff]) {
    assert.equal(parseRouteCode(formatRouteCode(seed)), seed);
  }
  assert.equal(formatRouteCode(0), 'ER2-00000000');
  assert.equal(formatRouteCode(0xffffffff), 'ER2-FFFFFFFF');
  assert.equal(parseRouteCode(' er2-deadbeef '), 0xdeadbeef);
  for (const invalid of [null, undefined, 42, '', 'ER3-00000000', 'ER2-123456789', 'ER2-1234567', 'ER2-0000000G', 'ER2-0x000001', 'ER2-00000001<script>']) {
    assert.equal(parseRouteCode(invalid), null, String(invalid));
  }
  for (const invalid of [-1, 2 ** 32, NaN, Infinity, 1.25, '42']) {
    assert.throws(() => formatRouteCode(invalid), RangeError);
  }
});

test('daily routes roll over at midnight UTC, not local midnight', () => {
  const a = dailyRoute(new Date('2026-12-07T00:00:00.000Z'));
  assert.deepEqual(a, dailyRoute(new Date('2026-12-06T19:00:00-05:00')));
  assert.deepEqual(a, dailyRoute(new Date('2026-12-07T23:59:59.999Z')));
  const b = dailyRoute(new Date('2026-12-08T00:00:00.000Z'));
  assert.equal(a.day, '2026-12-07');
  assert.equal(b.day, '2026-12-08');
  assert.notEqual(a.seed, b.seed);
  assert.equal(parseRouteCode(formatRouteCode(a.seed)), a.seed);
});

test('share links are deployment-path safe, clean and strictly imported', () => {
  const url = routeLink('https://example.org/Endless-Rapids/?tracking=123#menu', 0);
  assert.equal(url, 'https://example.org/Endless-Rapids/?route=ER2-00000000');
  assert.deepEqual(readRouteLink(url), { status: 'valid', seed: 0, ruleset: 'whitewater' });
  assert.deepEqual(readRouteLink('https://example.org/play?route=er2-ffffffff'), { status: 'valid', seed: 0xffffffff, ruleset: 'whitewater' });
  assert.deepEqual(readRouteLink('https://example.org/play'), { status: 'missing' });
  for (const href of ['https://example.org/?route=', 'https://example.org/?route=ER3-00000000', 'https://example.org/?route=ER2-00000000&route=ER2-00000001', 'https://example.org/?route=%3Cscript%3E', 'bad URL']) {
    assert.deepEqual(readRouteLink(href), { status: 'invalid' });
  }
});

test('schematic is bounded, deterministic, and matches both actual game modes', () => {
  for (const seed of [0, 42, 0x80000000, 0xffffffff]) {
    const preview = previewRoute(seed);
    assert.deepEqual(preview, previewRoute(seed));
    assert.deepEqual(preview.filter(o => o.type === 'gate').map(o => o.distance), [110, 220, 330]);
    for (const mode of ['expedition', 'zen']) {
      const simulation = new Simulation({ seed, mode });
      const actual = simulation.objects.filter(o => o.z <= PREVIEW_DISTANCE);
      assert.equal(preview.length, actual.length);
      preview.forEach((marker, i) => {
        const o = actual[i];
        assert.equal(marker.distance, o.z);
        assert.equal(marker.type, o.type);
        assert.equal(marker.lane, (o.x - riverCenter(o.z)) / riverWidth(o.z));
        assert.ok(Math.abs(marker.lane) + marker.gateHalfWidth <= 1);
        assert.equal(marker.gateHalfWidth, o.type === 'gate' ? o.width / (2 * riverWidth(o.z)) : 0);
      });
    }
  }
  assert.notDeepEqual(previewRoute(42), previewRoute(43));
  assert.throws(() => previewRoute(-1), RangeError);
});
