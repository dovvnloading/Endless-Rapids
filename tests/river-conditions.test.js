import assert from 'node:assert/strict';
import test from 'node:test';
import { rapidLineHint, riverObjectives, weatherPresentation } from '../src/ui/river-conditions.js';

test('the clean-line instrument uses chase-camera screen directions', () => {
  const state = { x: 4, rapid: { lineX: 9, lineWidth: 4 } };
  assert.match(rapidLineHint(state), /LEFT/);
  state.rapid.lineX = -2;
  assert.match(rapidLineHint(state), /RIGHT/);
  state.rapid.lineX = 4.3;
  assert.equal(rapidLineHint(state), 'ON THE CLEAN LINE');
  assert.equal(rapidLineHint({ x: 0, rapid: null }), '');
});

test('expedition challenges depend on earned counters and cap displayed progress', () => {
  const first = riverObjectives({ cleanGates: 4, cleanRapids: 2, perfectBraces: 1 });
  assert.equal(first.filter(goal => goal.complete).length, 0);
  const earned = riverObjectives({ cleanGates: 7, cleanRapids: 3, perfectBraces: 2 });
  assert.equal(earned.filter(goal => goal.complete).length, 3);
  assert.deepEqual(earned.map(goal => goal.progress), [5, 3, 2]);
  assert.deepEqual(riverObjectives({ cleanGates: NaN, cleanRapids: -2 }).map(goal => goal.count), [0, 0, 0]);
});

test('weather instrument prioritizes storms and visibility over decorative conditions', () => {
  assert.equal(weatherPresentation({ storm: .8, rain: .9, fog: .4 }).icon, 'storm');
  assert.equal(weatherPresentation({ rain: .7 }).icon, 'rain');
  const fog = weatherPresentation({ fog: .7, nextName: 'Mountain rain', distanceToChange: 64.2 });
  assert.equal(fog.icon, 'fog');
  assert.equal(fog.effect, 'REDUCED VISIBILITY');
  assert.equal(fog.forecast, 'Mountain rain · 65 m');
  assert.equal(weatherPresentation({ wind: -.9 }).icon, 'wind');
  assert.equal(weatherPresentation({ id: 'wind', wind: .7, rain: .12, storm: .28 }).icon, 'wind', 'overcast crosswinds must not show a lightning storm');
  assert.equal(weatherPresentation({ id: 'wind', wind: .3, rain: .5, storm: .24 }).icon, 'wind', 'the icon matches the named front as weather transitions');
});

test('a missing or non-finite forecast never displays a false immediate weather change', () => {
  assert.equal(weatherPresentation({ nextName:'Mountain rain', distanceToChange:Infinity }).forecast,'');
  assert.equal(weatherPresentation({ nextName:'Mountain rain' }).forecast,'');
  assert.equal(weatherPresentation({ nextName:'Mountain rain', distanceToChange:0 }).forecast,'Mountain rain · 0 m');
});
