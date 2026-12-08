import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { RiverProps } from '../src/render/props.js';
import { GameRenderer } from '../src/render/renderer.js';
import { createAerialUniforms } from '../src/render/aerial-perspective.js';

// Course IDs are intentionally reused on a new seed. Retaining a previous
// route's group here would draw a different hazard from the live collider.
test('restarting retires old hazard meshes before reusing their sector IDs', () => {
  const scene = new THREE.Scene();
  const props = new RiverProps(scene, createAerialUniforms());
  const id = 'hazard-1-0-0';
  props.update([{ id, type: 'wave', x: 2, z: 145, radius: .62, length: 4, rotation: 0 }], 0);
  const oldGroup = props.items.get(id).group;
  const renderer = { props, transition: 1, hitShake: .2 };
  GameRenderer.prototype.reset.call(renderer);
  assert.equal(props.items.size, 0);
  assert.ok(!scene.children.includes(oldGroup));
  props.update([{ id, type: 'strainer', x: -2, z: 145, radius: .52, length: 5, rotation: .15 }], 0);
  const group = props.items.get(id).group;
  assert.notEqual(group, oldGroup);
  assert.ok(group.userData.trunk, 'The new route must draw its actual timber hazard');
  assert.equal(group.position.x, -2);
  props.dispose();
});
