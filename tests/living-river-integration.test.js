import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { RiverWorld, insideEncounterClearing, shoreline, landHeight } from '../src/render/world.js';
import { generateEncounterSector } from '../src/game/encounters.js';
import { riverCenter } from '../src/game/river.js';
import { RiverAudio } from '../src/game/audio.js';

test('encounter anchors share the world shoreline and clear only their own bank', () => {
  for (let sector = 0; sector < 40; sector++) {
    const site = generateEncounterSector(219, sector);
    assert.ok(Math.abs(site.x - shoreline(site.z, site.side) - site.side * site.offset) < 1e-9);
    assert.ok(Number.isFinite(landHeight(site.offset, site.z, site.side)));
    assert.equal(insideEncounterClearing([site], site.x, site.z, site.side), true);
    assert.equal(insideEncounterClearing([site], site.x, site.z, -site.side), false);
    assert.equal(insideEncounterClearing([site], site.x, site.z + 30, site.side, 2.5), false);
    assert.equal(insideEncounterClearing([], site.x, site.z, site.side), false);
  }
});

function chunkSnapshot(group) {
  const batches = new Map();
  const ground = [];
  for (const mesh of group.children) {
    if (mesh.userData.ownedGeometry) {
      ground.push({ position: mesh.geometry.attributes.position.array.slice(), color: mesh.geometry.attributes.color.array.slice() });
    }
    if (!mesh.isInstancedMesh) continue;
    const key = `${mesh.name}:${mesh.userData.variant ?? ''}:${mesh.userData.baseDetail ?? ''}:${mesh.userData.shadowCandidate}`;
    const instances = [];
    for (let index = 0; index < mesh.count; index++) {
      const matrix = Array.from(mesh.instanceMatrix.array.slice(index * 16, index * 16 + 16));
      const color = Array.from(mesh.instanceColor.array.slice(index * 3, index * 3 + 3));
      const x = matrix[12], z = matrix[14] + group.position.z;
      instances.push({ signature: [...matrix, ...color].join(','), x, z, side: x > riverCenter(z) ? 1 : -1 });
    }
    batches.set(key, { instances, tree: mesh.userData.treeBatch, name: mesh.name });
  }
  return { batches, ground };
}

test('clearings preserve terrain and random placement elsewhere, and rebuild only affected chunks', () => {
  const world = new RiverWorld(new THREE.Scene(), { quality: 'low' });
  try {
    const before = new Map([...world.chunks].map(([index, group]) => [index, { group, snapshot: chunkSnapshot(group) }]));
    const site = { ...generateEncounterSector(34, 0), kind: 'cabin', offset: 5.5 };
    site.x = shoreline(site.z, site.side) + site.side * site.offset;
    world.setEncounters([site]);
    world.update(0, 1);

    let changedChunks = 0, removedInstances = 0;
    for (const [index, group] of world.chunks) {
      const original = before.get(index);
      if (group === original.group) continue;
      changedChunks++;
      const after = chunkSnapshot(group);
      assert.deepEqual(after.ground, original.snapshot.ground, 'a clearing never reshapes the riverbank');
      for (const [key, batch] of after.batches) {
        const prior = original.snapshot.batches.get(key);
        assert.ok(prior, 'a clearing must not introduce a different instance batch');
        const priorSignatures = new Set(prior.instances.map(instance => instance.signature));
        for (const instance of batch.instances) {
          assert.ok(priorSignatures.has(instance.signature), `${batch.name}: remaining transforms and colors must retain their seed`);
          if (batch.tree || ['Fern understory', 'Riverbank sedges'].includes(batch.name)) {
            assert.equal(insideEncounterClearing([site], instance.x, instance.z, instance.side, batch.tree ? 2.5 : 0), false);
          }
        }
        assert.deepEqual(
          batch.instances.filter(instance => instance.side !== site.side).map(instance => instance.signature),
          prior.instances.filter(instance => instance.side !== site.side).map(instance => instance.signature),
          'the other bank must remain exactly unchanged',
        );
      }
      for (const [key, batch] of original.snapshot.batches) {
        removedInstances += batch.instances.length - (after.batches.get(key)?.instances.length || 0);
      }
    }
    assert.ok(changedChunks > 0 && changedChunks <= 2, `a single scene rebuilt ${changedChunks} chunks`);
    assert.ok(removedInstances > 0, 'the chosen scene must actually clear some vegetation or stone');

    const settled = new Map(world.chunks);
    for (let frame = 0; frame < 120; frame++) {
      world.setEncounters([{ ...site, observed: true, reaction: frame / 120 }]);
      world.update(0, 1 + frame / 60);
    }
    for (const [index, group] of settled) assert.equal(world.chunks.get(index), group, 'reaction animation must not rebuild scenery');

    const distant = { ...generateEncounterSector(34, 15), reaction: 0 };
    world.setEncounters([site, distant]);
    world.update(0, 4);
    for (const [index, group] of settled) assert.equal(world.chunks.get(index), group, 'an offscreen arrival must not rebuild the visible world');

    world.setEncounters([]);
    world.update(0, 5);
    for (const [index, group] of world.chunks) {
      const restored = chunkSnapshot(group), original = before.get(index).snapshot;
      assert.deepEqual(restored.ground, original.ground);
      assert.deepEqual(restored.batches, original.batches, 'removing a scene must restore the exact seeded landscape');
    }
  } finally { world.dispose(); }
});

function audioHarness({ stereo = true } = {}) {
  const nodes = [];
  const parameter = () => ({
    value: 0, scheduled: [],
    setValueAtTime(value, time) { this.value = value; this.scheduled.push([value, time]); },
    exponentialRampToValueAtTime(value, time) { this.value = value; this.scheduled.push([value, time]); },
  });
  const node = type => {
    const result = {
      type, connections: [], disconnections: 0,
      connect(destination) { this.connections.push(destination); },
      disconnect() { this.disconnections++; },
    };
    nodes.push(result);
    return result;
  };
  const context = {
    state: 'running', currentTime: 12,
    createOscillator() {
      return Object.assign(node('oscillator'), {
        frequency: parameter(), starts: [], stops: [],
        start(time) { this.starts.push(time); },
        stop(time) { this.stops.push(time); },
      });
    },
    createGain() { return Object.assign(node('gain'), { gain: parameter() }); },
    async close() { this.state = 'closed'; },
  };
  if (stereo) context.createStereoPanner = () => Object.assign(node('panner'), { pan: parameter() });
  const audio = new RiverAudio();
  audio.context = context;
  audio.effects = node('effects');
  audio._started = true;
  return { audio, context, nodes };
}

test('sighting audio uses the visible bank and releases every transient node when finished', () => {
  const { audio, nodes } = audioHarness();
  for (const [kind, side] of [['bigfoot', 1], ['tracks', -1], ['heron', 1], ['otters', -1], ['angler', 1]]) {
    const start = nodes.length;
    audio.play('sighting', { kind, side });
    const created = nodes.slice(start);
    assert.equal(audio.sources.size, 2);
    const panners = created.filter(node => node.type === 'panner');
    assert.equal(panners.length, 2);
    assert.ok(panners.every(node => Math.sign(node.pan.value) === -side), 'world +X is screen-left in the downstream camera');
    for (const source of [...audio.sources]) {
      assert.ok(source.stops[0] > source.starts[0]);
      source.onended();
    }
    assert.equal(audio.sources.size, 0);
    assert.ok(created.every(node => node.disconnections === 1), 'oscillators, envelopes, and panners all disconnect');
  }
  audio.dispose();
});

test('sighting audio falls back without stereo panning and stays silent when muted or suspended', () => {
  const { audio, context, nodes } = audioHarness({ stereo: false });
  assert.doesNotThrow(() => audio.play('sighting', { kind: 'bigfoot', side: -1 }));
  assert.equal(audio.sources.size, 2);
  assert.ok(nodes.filter(node => node.type === 'gain').every(gain => gain.connections.includes(audio.effects)));
  for (const source of [...audio.sources]) source.onended();
  const count = nodes.length;
  audio.muted = true;
  audio.play('sighting', { kind: 'angler', side: 1 });
  audio.muted = false;
  context.state = 'suspended';
  audio.play('sighting', { kind: 'heron', side: 1 });
  assert.equal(nodes.length, count, 'silent contexts must not allocate one-shots');
  assert.equal(audio.sources.size, 0);
  context.state = 'running';
  audio.play('sighting', { kind: 'tracks', side: 1 });
  const sources = [...audio.sources];
  audio.dispose();
  assert.equal(audio.context, null);
  assert.equal(audio.sources.size, 0);
  assert.equal(context.state, 'closed');
  assert.ok(sources.every(source => source.stops.includes(undefined) && source.disconnections >= 1));
  for (const source of sources) assert.doesNotThrow(() => source.onended(), 'late end callbacks are safe after disposal');
});
