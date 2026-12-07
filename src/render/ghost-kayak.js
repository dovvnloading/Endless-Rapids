import * as THREE from 'three';
import { createKayak } from './kayak.js';
import { kayakSurfacePose } from './water-field.js';
import { clamp } from '../game/river.js';

/** A visual echo only. No collision body, wake, particle emitter or shadow. */
export class GhostKayak {
  constructor(scene) {
    this.kayak = createKayak();
    this.group = this.kayak.group;
    this.group.name = 'Personal best ghost';
    this.hull = new THREE.MeshBasicMaterial({ color: 0x9beaff, transparent: true, opacity: .48, depthWrite: false });
    this.body = new THREE.MeshBasicMaterial({ color: 0xc6f6ff, transparent: true, opacity: .36, depthWrite: false });
    this.group.traverse(node => {
      if (!node.isMesh) return;
      node.material = node.geometry.hasAttribute('color') ? this.hull : this.body;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    this.group.visible = false;
    scene.add(this.group);
  }

  update(time, pose, player) {
    if (!pose) { this.group.visible = false; return; }
    const separation = Math.hypot(pose.x - player.x, pose.z - player.z);
    const dz = pose.z - player.z;
    // Protect readability when paths overlap; avoid drawing beyond the local
    // camera. The HUD still reports the gap when the model is hidden.
    const fade = clamp((separation - 1.6) / 2.2, 0, 1) * clamp((108 - dz) / 18, 0, 1) * clamp((dz + 13) / 5, 0, 1);
    this.group.visible = fade > .01;
    if (!this.group.visible) return;
    this.hull.opacity = .56 * fade;
    this.body.opacity = .40 * fade;
    const surface = kayakSurfacePose(pose.x, pose.z, time, pose.steer);
    this.group.position.set(pose.x, surface.height + .035, pose.z);
    this.group.rotation.set(surface.pitch, pose.steer * .19, surface.roll);
    this.kayak.update(time, pose.steer, pose.speed, pose.boosting);
  }

  dispose() {
    this.kayak.dispose();
    this.hull.dispose();
    this.body.dispose();
  }
}
