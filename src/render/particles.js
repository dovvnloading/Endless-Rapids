import * as THREE from 'three';
import { riverCenter, riverWidth, random } from '../game/river.js';

const COUNT = 600;
const WATER = 0;
const SPARK = 1;
const MIST = 2;
const MOTES = 3;

/** A single bounded point-sprite draw for spray, a soft wake, mist and sun motes. */
export class RiverParticles {
  constructor(scene) {
    this.scene = scene;
    this.random = random(127541);
    this.cursor = 0;
    this.sprayAccumulator = 0;
    this.ambientAccumulator = 0;
    this.positions = new Float32Array(COUNT * 3);
    this.colors = new Float32Array(COUNT * 3);
    this.sizes = new Float32Array(COUNT);
    this.alphas = new Float32Array(COUNT);
    this.velocity = new Float32Array(COUNT * 3);
    this.life = new Float32Array(COUNT);
    this.age = new Float32Array(COUNT);
    this.opacity = new Float32Array(COUNT);
    this.kind = new Uint8Array(COUNT);
    this.baseSize = new Float32Array(COUNT);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { pixelRatio: { value: 1 } },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      vertexColors: true,
      blending: THREE.NormalBlending,
      vertexShader: `
        attribute float size;
        attribute float alpha;
        uniform float pixelRatio;
        varying vec3 vTint;
        varying float vAlpha;
        void main() {
          vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewPosition;
          gl_PointSize = clamp(size * pixelRatio * 580.0 / max(1.0, -viewPosition.z), 1.0, 100.0);
          vTint = color;
          vAlpha = alpha;
        }
      `,
      fragmentShader: `
        varying vec3 vTint;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float r = length(uv) * 2.0;
          if (r > 1.0 || vAlpha < 0.005) discard;
          float soft = pow(max(0.0, 1.0 - r * r), 2.1);
          float highlight = exp(-dot(uv - vec2(-0.08, 0.10), uv - vec2(-0.08, 0.10)) * 45.0);
          gl_FragColor = vec4(vTint * (0.87 + highlight * 0.25), soft * vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'River spray, mist and sun motes';
    // Positions move every frame; one bounded particle draw is cheaper than rebuilding its sphere.
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, life, size, opacity, kind = WATER) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % COUNT;
    const p = i * 3;
    this.positions[p] = x;
    this.positions[p + 1] = y;
    this.positions[p + 2] = z;
    this.velocity[p] = vx;
    this.velocity[p + 1] = vy;
    this.velocity[p + 2] = vz;
    this.life[i] = life;
    this.age[i] = 0;
    this.baseSize[i] = size;
    this.sizes[i] = size;
    this.opacity[i] = opacity;
    this.alphas[i] = kind === WATER || kind === SPARK ? opacity : 0;
    this.kind[i] = kind;
    if (kind === SPARK) {
      this.colors[p] = 0.79; this.colors[p + 1] = 0.94; this.colors[p + 2] = 0.50;
    } else if (kind === MOTES) {
      this.colors[p] = 1.0; this.colors[p + 1] = 0.84; this.colors[p + 2] = 0.55;
    } else {
      this.colors[p] = 0.88; this.colors[p + 1] = 0.98; this.colors[p + 2] = 0.95;
    }
  }

  burst(x, z, type = 'hit') {
    const rng = this.random;
    const gate = type === 'gate';
    const count = gate ? 32 : 72;
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const strength = gate ? 1.2 + rng() * 2.2 : 1.5 + rng() * 4.2;
      this.emit(
        x + Math.sin(angle) * 0.4,
        0.15 + rng() * (gate ? 0.8 : 0.25),
        z + Math.cos(angle) * 0.5,
        Math.sin(angle) * strength,
        1.5 + rng() * (gate ? 1.7 : 4.2),
        Math.cos(angle) * strength,
        0.7 + rng() * 0.9,
        0.05 + rng() * (gate ? 0.10 : 0.19),
        0.7 + rng() * 0.25,
        gate ? SPARK : WATER,
      );
    }
  }

  update(dt, time, state, playing = true) {
    dt = Math.min(0.1, Math.max(0, dt));
    const rng = this.random;
    const x = state.x ?? riverCenter(state.z || 0);
    const z = state.z || 0;
    const speed = state.speed || 0;
    const activeSpeed = playing ? speed : Math.min(speed, 4);
    this.sprayAccumulator += dt * (playing ? 45 + activeSpeed * 3.5 + (state.boosting ? 35 : 0) : 14);
    while (this.sprayAccumulator >= 1) {
      this.sprayAccumulator -= 1;
      const side = rng() < 0.5 ? -1 : 1;
      const bow = rng() < 0.45;
      this.emit(
        x + side * (bow ? 0.16 + rng() * 0.15 : 0.35 + rng() * 0.20),
        0.08 + rng() * 0.1,
        z + (bow ? 1.5 + rng() * 0.35 : -1.3 - rng() * 0.7),
        side * (0.3 + rng() * 0.9 + activeSpeed * 0.035),
        0.4 + rng() * (state.boosting ? 2.1 : 1.2),
        activeSpeed * (bow ? 0.37 : 0.12) - rng() * 1.4,
        0.7 + rng() * 0.9,
        0.04 + rng() * 0.13,
        0.35 + rng() * 0.45,
      );
    }

    // Sparse ambient particles catch the sun over nearby bank and riffles.
    this.ambientAccumulator += dt * 10;
    while (this.ambientAccumulator >= 1) {
      this.ambientAccumulator -= 1;
      const zz = z + 4 + rng() * 65;
      const center = riverCenter(zz);
      const mote = rng() < 0.35;
      const xx = center + (rng() - 0.5) * riverWidth(zz) * 1.9;
      this.emit(
        xx, mote ? 0.9 + rng() * 3.7 : 0.25 + rng() * 0.9, zz,
        -0.12 + rng() * 0.3, mote ? 0.06 : 0.08, 0.18 + rng() * 0.35,
        4 + rng() * 4,
        mote ? 0.025 + rng() * 0.025 : 0.9 + rng() * 1.8,
        mote ? 0.45 : 0.035,
        mote ? MOTES : MIST,
      );
    }

    for (let i = 0; i < COUNT; i++) {
      if (this.life[i] <= 0) continue;
      this.age[i] += dt;
      const age = this.age[i], life = this.life[i];
      const p = i * 3;
      if (age >= life || Math.abs(this.positions[p + 2] - z) > 110) {
        this.life[i] = 0;
        this.alphas[i] = 0;
        continue;
      }
      const kind = this.kind[i];
      this.positions[p] += this.velocity[p] * dt;
      this.positions[p + 1] += this.velocity[p + 1] * dt;
      this.positions[p + 2] += this.velocity[p + 2] * dt;
      if (kind === WATER || kind === SPARK) {
        this.velocity[p + 1] -= dt * (kind === WATER ? 7.8 : 3.0);
        this.velocity[p] *= Math.max(0, 1 - dt * 1.5);
        if (this.positions[p + 1] < 0.025) {
          this.positions[p + 1] = 0.025;
          this.velocity[p + 1] = 0;
          this.sizes[i] = this.baseSize[i] * 1.8;
        }
        this.alphas[i] = this.opacity[i] * Math.pow(1 - age / life, 1.2);
      } else {
        this.positions[p] += Math.sin(time * 0.9 + i * 0.5) * dt * 0.06;
        this.sizes[i] = this.baseSize[i] * (kind === MIST ? 1 + age * 0.16 : 1);
        this.alphas[i] = this.opacity[i] * Math.sin(Math.PI * age / life);
      }
    }
    for (const key of ['position', 'color', 'size', 'alpha']) this.geometry.attributes[key].needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}
