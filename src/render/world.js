import * as THREE from 'three';
import { riverCenter, riverWidth, random } from '../game/river.js';

const CHUNK = 36;
const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const color = new THREE.Color();
const palettes = [
  { stone: '#717d72', light: '#a8ad94', moss: '#647553', foliage: '#324d3d', tips: '#5f7951', earth: '#414e3d' },
  { stone: '#6b7c7b', light: '#a0aaa0', moss: '#536e5d', foliage: '#2c4940', tips: '#577568', earth: '#3d4c44' },
  { stone: '#877e65', light: '#b3aa87', moss: '#817b43', foliage: '#5b633d', tips: '#a29148', earth: '#514f36' },
];

function noise(x, z) {
  return Math.sin(x * 0.37 + z * 0.125) * 0.46 + Math.sin(x * 0.83 - z * 0.251) * 0.28 + Math.sin(x * 1.73 + z * 0.587) * 0.14;
}

function landHeight(offset, z, side) {
  const terrace = Math.max(0, offset - 2.5);
  const ridge = 0.65 + 0.35 * Math.sin(z * 0.024 + side * 2.4);
  const height = 0.15 + terrace * 0.24 + Math.pow(Math.max(0, terrace - 5), 0.72) * ridge * 0.46;
  return Math.max(0.1, height + noise(offset * side, z) * Math.min(1.9, offset * 0.19));
}

function append(list, x, y, z, sx, sy, sz, hex, rotation = 0, variation = 1, lean = 0) {
  list.push({ x, y, z, sx, sy, sz, hex, rotation, variation, lean });
}

function makeInstances(geometry, material, list, name, shadows = true) {
  if (!list.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, list.length);
  mesh.name = name;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    position.set(a.x, a.y, a.z);
    scale.set(a.sx, a.sy, a.sz);
    quat.setFromEuler(new THREE.Euler(a.lean, a.rotation, 0));
    matrix.compose(position, quat, scale);
    mesh.setMatrixAt(i, matrix);
    color.set(a.hex).multiplyScalar(a.variation);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function makeMountain(cx, cz, radius, height, seed, distance) {
  const rng = random(seed);
  const n = 48;
  const positions = [];
  const colors = [];
  const indices = [];
  const stone = new THREE.Color(distance ? '#8da5a0' : '#738c80');
  const snow = new THREE.Color(distance ? '#e0e7d9' : '#cbd3bd');
  const foothill = new THREE.Color(distance ? '#7e9a8f' : '#4d6c57');
  const c = new THREE.Color();
  const phase = rng() * 8;
  const peakOffset = (rng() - 0.5) * radius * 0.35;
  for (let iz = 0; iz <= n; iz++) {
    for (let ix = 0; ix <= n; ix++) {
      const x = (ix / n * 2 - 1) * radius;
      const z = (iz / n * 2 - 1) * radius;
      const dx = (x - peakOffset) / radius;
      const dz = z / radius;
      const r = Math.sqrt(dx * dx + dz * dz);
      const angle = Math.atan2(dz, dx);
      const ridges = 1 + Math.sin(angle * 5 + phase) * 0.11 + Math.sin(angle * 11 - r * 4 + phase) * 0.055;
      let y = Math.pow(Math.max(0, 1 - r * ridges), 1.35) * height;
      y += Math.sin(x * 0.107 + z * 0.036 + phase) * Math.sin(z * 0.132 - x * 0.04) * Math.min(4.5, y * 0.1);
      y += Math.sin(x * 0.318 + phase) * Math.cos(z * 0.283) * Math.min(1.5, y * 0.03);
      positions.push(cx + x, y - 1.6, cz + z);
      const snowline = height * (0.65 + 0.1 * Math.sin(x * 0.089 + z * 0.08));
      c.copy(y > snowline ? snow : y > height * 0.36 ? stone : foothill);
      c.multiplyScalar(0.92 + (Math.sin(x * 0.29 + z * 0.12) * 0.5 + 0.5) * 0.14);
      colors.push(c.r, c.g, c.b);
      if (iz < n && ix < n) {
        const a = iz * (n + 1) + ix;
        indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true, fog: false }));
  mesh.name = 'Alpine summit';
  return mesh;
}

/** Bounded, deterministic terrain. A chunk is eight instanced draws at most. */
export class RiverWorld {
  constructor(scene, { quality = 'high' } = {}) {
    this.scene = scene;
    this.quality = quality === 'medium' ? 'balanced' : quality;
    this.chunks = new Map();
    this.root = new THREE.Group();
    this.root.name = 'Endless alpine river';
    this.scene.add(this.root);
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.rockMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.025 });
    this.wetMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.37, metalness: 0.05 });
    this.leafMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, metalness: 0 });
    this.barkMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    this.mountains = new THREE.Group();
    this.mountains.name = 'Atmospheric mountain range';
    this.root.add(this.mountains);
    const peaks = [
      [-275, 395, 190, 160, 511, true],
      [-90, 465, 205, 185, 523, true],
      [125, 455, 185, 151, 543, true],
      [300, 410, 210, 168, 572, true],
      [-205, 280, 145, 115, 91, false],
      [220, 310, 150, 132, 104, false],
      [35, 440, 130, 136, 183, false],
    ];
    peaks.forEach((p) => this.mountains.add(makeMountain(...p)));
    this.birds = new THREE.Group();
    this.root.add(this.birds);
    const birdGeometry = new THREE.BufferGeometry();
    birdGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.65, 0.14, 0, 0, 0, 0.08, 0.65, 0.14, 0, 0, 0, 0.08, -0.65, 0.14, 0, -0.2, 0.03, 0.18, 0, 0, 0.08, 0.65, 0.14, 0, 0.2, 0.03, 0.18], 3));
    const birdMaterial = new THREE.MeshBasicMaterial({ color: '#354b44', side: THREE.DoubleSide });
    for (let i = 0; i < 6; i++) {
      const bird = new THREE.Mesh(birdGeometry, birdMaterial);
      bird.scale.setScalar(0.75 + i * 0.07);
      this.birds.add(bird);
    }
    this.lastZ = 0;
    this.update(0, 0);
  }

  buildChunk(index) {
    const group = new THREE.Group();
    group.name = `Riverbank ${index}`;
    group.position.z = index * CHUNK;
    const start = index * CHUNK;
    const rng = random((index + 50000) * 62851);
    const biome = ((Math.floor(Math.max(0, start) / 1500) % 3) + 3) % 3;
    const palette = palettes[biome];
    const low = this.quality === 'low';
    const banks = [], caps = [], rocks = [], wet = [], foliage = [], bark = [], accents = [];
    const step = low ? 2 : 1.5;
    for (const side of [-1, 1]) {
      for (let zz = 0; zz < CHUNK; zz += step) {
        const worldZ = start + zz;
        const center = riverCenter(worldZ);
        const edge = riverWidth(worldZ);
        for (let d = 0; d < 33; d += step) {
          const terrace = Math.floor(landHeight(d, worldZ, side) / 0.34) * 0.34;
          const y = Math.max(0.06, terrace);
          const jitter = noise(d * side * 0.25, worldZ) * 0.32;
          const x = center + side * (edge + d + 0.28 + jitter);
          append(banks, x, (y - 2.7) / 2, zz, step + 0.045, y + 2.7, step + 0.055, d < 4.5 ? palette.stone : palette.earth, 0, 0.84 + rng() * 0.24);
          if (d < 7.5 || rng() < 0.22) {
            append(caps, x, y + 0.025, zz, step * (0.88 + rng() * 0.12), 0.12 + rng() * 0.08, step * (0.82 + rng() * 0.16), d < 4 ? palette.light : palette.moss, 0, 0.78 + rng() * 0.35);
          }
          if (d < 2 && rng() < 0.46) {
            append(wet, x - side * (0.2 + rng() * 0.7), -0.08 + rng() * 0.21, zz + rng() * 0.7, 0.24 + rng() * 0.55, 0.22 + rng() * 0.38, 0.3 + rng() * 0.65, palette.stone, rng() * 0.3, 0.6 + rng() * 0.26);
          }
        }
      }
      // The forest floor continues out of view, closing the horizon behind the fine bank detail.
      for (let zz = 0; zz < CHUNK; zz += 4.5) {
        const worldZ = start + zz;
        for (let d = 35; d < 98; d += 5) {
          const height = landHeight(d, worldZ, side) + Math.sin(worldZ * 0.018 + side * 1.7) * Math.max(0, d - 30) * 0.06;
          append(banks, riverCenter(worldZ) + side * (riverWidth(worldZ) + d), (height - 3) / 2, zz, 5.1, height + 3, 4.6, palette.earth, 0, 0.82 + rng() * 0.16);
        }
      }
      // Boulders are sculpted from small mineral cells with moss tucked into their crowns.
      for (let b = 0; b < (low ? 3 : 5); b++) {
        const zz = rng() * CHUNK;
        const worldZ = start + zz;
        const radius = 1.05 + rng() * 1.7;
        const offset = 1 + rng() * 6.5;
        const x = riverCenter(worldZ) + side * (riverWidth(worldZ) + offset);
        const base = landHeight(offset, worldZ, side) - 0.2;
        const cell = low ? 0.6 : 0.44;
        const stretch = 0.75 + rng() * 0.6;
        for (let rx = -radius; rx <= radius; rx += cell) {
          for (let rz = -radius; rz <= radius; rz += cell) {
            const dist = (rx * rx + rz * rz * stretch) / (radius * radius);
            if (dist > 0.93 + rng() * 0.13) continue;
            const h = Math.max(cell, Math.sqrt(1 - Math.min(1, dist)) * radius * 0.85 + noise(rx * 4, rz * 4 + b) * 0.3);
            const quantized = Math.ceil(h / cell) * cell;
            append(rocks, x + rx, base + quantized * 0.5, zz + rz, cell * 0.99, quantized, cell * 0.99, palette.stone, 0, 0.75 + rng() * 0.35);
            if (dist < 0.6 && rng() < 0.39) append(accents, x + rx, base + quantized + 0.035, zz + rz, cell * 0.99, 0.07, cell * 0.99, palette.moss, 0, 0.8 + rng() * 0.5);
          }
        }
      }
      // Fine layered sprays, not stacked cone primitives: the silhouette reads as fir needles.
      const treeCount = low ? 5 : 8;
      for (let t = 0; t < treeCount; t++) {
        const zz = (t + rng() * 0.8) / treeCount * CHUNK;
        const worldZ = start + zz;
        const offset = 9 + rng() * 25;
        const x = riverCenter(worldZ) + side * (riverWidth(worldZ) + offset);
        const y = landHeight(offset, worldZ, side);
        const height = 7 + rng() * 11;
        const radius = height * (0.15 + rng() * 0.035);
        const trunkWidth = height * 0.022;
        append(bark, x, y + height * 0.45, zz, trunkWidth, height * 0.9, trunkWidth, '#554f3e', 0, 0.8 + rng() * 0.3);
        const tiers = low ? 8 : 11;
        const phase = rng() * Math.PI * 2;
        for (let tier = 0; tier < tiers; tier++) {
          const fraction = tier / tiers;
          const yy = y + height * (0.16 + fraction * 0.78);
          const spread = radius * (1 - fraction) * (0.87 + rng() * 0.2);
          const branches = tier > tiers - 3 ? 5 : low ? 7 : 9;
          for (let branch = 0; branch < branches; branch++) {
            const angle = branch / branches * Math.PI * 2 + phase + tier * 0.57;
            const reach = spread * (0.8 + rng() * 0.28);
            const dx = Math.sin(angle), dz = Math.cos(angle);
            append(foliage, x + dx * reach * 0.47, yy + reach * 0.06, zz + dz * reach * 0.47, Math.max(0.12, reach * 0.31), 0.18 + (1 - fraction) * 0.23, reach * 1.05, palette.foliage, angle, 0.72 + rng() * 0.44, 0.11);
            if (!low) {
              append(foliage, x + dx * reach * 0.84, yy + reach * 0.16 + 0.08, zz + dz * reach * 0.84, 0.14 + reach * 0.14, 0.14 + (1 - fraction) * 0.13, reach * 0.37, tier > tiers * 0.62 || branch % 3 === 0 ? palette.tips : palette.foliage, angle, 0.88 + rng() * 0.26, -0.13);
            }
          }
          append(foliage, x, yy + 0.2, zz, Math.max(0.16, spread * 0.5), 0.48, Math.max(0.16, spread * 0.5), palette.foliage, phase, 0.84);
        }
        append(foliage, x, y + height * 0.97, zz, 0.13, height * 0.12, 0.13, palette.tips, 0, 1.1);
      }
      // Low riverside plants, fern leaflets, grasses and occasional tiny wildflowers.
      for (let p = 0; p < (low ? 14 : 28); p++) {
        const zz = rng() * CHUNK;
        const worldZ = start + zz;
        const offset = 3.5 + rng() * 12;
        const x = riverCenter(worldZ) + side * (riverWidth(worldZ) + offset);
        const y = Math.floor(landHeight(offset, worldZ, side) / 0.34) * 0.34 + 0.12;
        const radius = 0.3 + rng() * 0.5;
        for (let leaf = 0; leaf < 5; leaf++) {
          const angle = leaf * 1.256 + rng() * 0.4;
          append(accents, x + Math.sin(angle) * radius * 0.28, y + radius * 0.3, zz + Math.cos(angle) * radius * 0.28, 0.07 + radius * 0.08, 0.07, radius, palette.tips, angle, 0.8 + rng() * 0.4, -0.42);
        }
        if (!low && rng() < 0.15) append(accents, x, y + radius * 0.65, zz, 0.08, 0.08, 0.08, '#d3be73', 0, 1.15);
      }
    }

    const specs = [
      [banks, this.rockMaterial, 'Terraced riverbank', false],
      [caps, this.rockMaterial, 'Granite and moss surface', true],
      [rocks, this.rockMaterial, 'Sculpted mineral boulders', true],
      [wet, this.wetMaterial, 'Wet shoreline pebbles', true],
      [bark, this.barkMaterial, 'Fir trunks', true],
      [foliage, this.leafMaterial, 'Fine fir needle sprays', !low],
      [accents, this.leafMaterial, 'Moss, ferns and wildflowers', false],
    ];
    for (const [list, material, name, shadow] of specs) {
      const mesh = makeInstances(this.box, material, list, name, shadow);
      if (mesh) group.add(mesh);
    }
    this.root.add(group);
    this.chunks.set(index, group);
  }

  update(z, time) {
    this.lastZ = z;
    const current = Math.floor(z / CHUNK);
    const before = 2;
    const ahead = this.quality === 'low' ? 7 : this.quality === 'balanced' ? 9 : 11;
    for (const [index, group] of this.chunks) {
      if (index < current - before || index > current + ahead) {
        this.root.remove(group);
        group.traverse((object) => { if (object.isInstancedMesh) object.dispose(); });
        this.chunks.delete(index);
      }
    }
    for (let index = current - before; index <= current + ahead; index++) {
      if (!this.chunks.has(index)) this.buildChunk(index);
    }
    // Parallax moves the broad peaks slowly and continuously; there is no horizon seam.
    this.mountains.position.set(riverCenter(z) * 0.3, -2, z);
    this.birds.position.z = z;
    for (let i = 0; i < this.birds.children.length; i++) {
      const bird = this.birds.children[i];
      bird.position.set(riverCenter(z) + Math.sin(time * 0.055 + i * 0.31) * 40 + i * 3, 30 + i * 1.8 + Math.sin(time * 0.6 + i) * 0.8, 155 + i * 9);
      bird.rotation.z = Math.sin(time * 1.1 + i * 2) * 0.15;
      bird.rotation.y = Math.sin(time * 0.07) * 0.7;
    }
  }

  setQuality(quality) {
    quality = quality === 'medium' ? 'balanced' : quality;
    if (quality === this.quality) return;
    this.quality = quality;
    for (const group of this.chunks.values()) {
      this.root.remove(group);
      group.traverse((object) => { if (object.isInstancedMesh) object.dispose(); });
    }
    this.chunks.clear();
    this.update(this.lastZ, 0);
  }

  dispose() {
    this.scene.remove(this.root);
    for (const group of this.chunks.values()) group.traverse((object) => { if (object.isInstancedMesh) object.dispose(); });
    this.chunks.clear();
    this.box.dispose();
    for (const material of [this.rockMaterial, this.wetMaterial, this.leafMaterial, this.barkMaterial]) material.dispose();
    this.mountains.traverse((object) => { object.geometry?.dispose(); object.material?.dispose(); });
    this.birds.children[0]?.geometry.dispose();
    this.birds.children[0]?.material.dispose();
  }
}
